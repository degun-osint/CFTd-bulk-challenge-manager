import os
from flask import Blueprint, render_template, jsonify, request, send_from_directory, url_for, redirect
from CTFd.models import Challenges, Flags, Awards, db
from CTFd.utils.decorators import admins_only, during_ctf_time_only
from CTFd.utils.decorators.visibility import check_challenge_visibility
from CTFd.utils import get_config, set_config
from CTFd.utils.user import get_current_user, get_current_team, authed, is_admin
from CTFd.utils.challenges import get_all_challenges, get_solve_ids_for_user_id
from CTFd.cache import clear_standings
from CTFd.plugins.migrations import upgrade
from sqlalchemy import or_
import json
from datetime import datetime, timezone


def utcnow():
    """Naive UTC timestamp.

    All availability datetimes are stored and compared as naive UTC. The
    admin frontend converts to/from the browser's local time, so the server
    timezone never matters. Use this instead of datetime.now() everywhere.
    """
    return datetime.now(timezone.utc).replace(tzinfo=None)


# Throttle state for the availability sweep run in before_request.
# Per worker process; a coarse interval is fine for unlock scheduling.
_availability_sweep = {"last": None}
_AVAILABILITY_SWEEP_INTERVAL = 60  # seconds

# Model to store the challenge layout
class ChallengeLayout(db.Model):
    __tablename__ = "challenge_layout"
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.Text, default="default")
    value = db.Column(db.JSON, default={})

    def __init__(self, name="default", value=None):
        self.name = name
        if value is None:
            self.value = {}
        else:
            self.value = value

# Model to store penalty settings per challenge
class ChallengePenalty(db.Model):
    __tablename__ = "challenge_penalties"
    id = db.Column(db.Integer, primary_key=True)
    challenge_id = db.Column(db.Integer, db.ForeignKey('challenges.id', ondelete='CASCADE'), unique=True)
    penalty_type = db.Column(db.String(20), default="percentage")  # percentage or fixed
    penalty_value = db.Column(db.Integer, default=0)
    enabled = db.Column(db.Boolean, default=True)
    
    def __init__(self, challenge_id, penalty_type="percentage", penalty_value=0, enabled=True):
        self.challenge_id = challenge_id
        self.penalty_type = penalty_type
        self.penalty_value = penalty_value
        self.enabled = enabled

# Model to store bonus settings per challenge
class ChallengeBonus(db.Model):
    __tablename__ = "challenge_bonuses"
    id = db.Column(db.Integer, primary_key=True)
    challenge_id = db.Column(db.Integer, db.ForeignKey('challenges.id', ondelete='CASCADE'), unique=True)
    bonus_type = db.Column(db.String(20), default="percentage")  # percentage or fixed
    bonus_value = db.Column(db.Integer, default=0)
    bonus_solves = db.Column(db.Integer, default=3)  # Number of first solves that get bonus
    bonus_decrement = db.Column(db.Integer, default=0)  # Decrement between solves
    enabled = db.Column(db.Boolean, default=True)
    
    def __init__(self, challenge_id, bonus_type="percentage", bonus_value=0, bonus_solves=3, bonus_decrement=0, enabled=True):
        self.challenge_id = challenge_id
        self.bonus_type = bonus_type
        self.bonus_value = bonus_value
        self.bonus_solves = bonus_solves
        self.bonus_decrement = bonus_decrement
        self.enabled = enabled

# Model to store challenge availability dates
class ChallengeAvailability(db.Model):
    __tablename__ = "challenge_availability"
    id = db.Column(db.Integer, primary_key=True)
    challenge_id = db.Column(db.Integer, db.ForeignKey('challenges.id', ondelete='CASCADE'), unique=True)
    available_at = db.Column(db.DateTime)
    
    def __init__(self, challenge_id, available_at=None):
        self.challenge_id = challenge_id
        self.available_at = available_at

def load(app):
    dir_path = os.path.dirname(os.path.realpath(__file__))
    
    # Schema setup. On MySQL/MariaDB/Postgres this applies the Alembic
    # migrations under migrations/; on SQLite upgrade() falls back to
    # create_all() (see CTFd/plugins/migrations.py). create_all() is also
    # called as an idempotent safety net for any table missing from the models.
    with app.app_context():
        upgrade(plugin_name="bulk_challenge_manager")
        db.create_all()
        # Seed the default layout row. This is data, not schema, so it lives
        # here (migrations don't run on SQLite) and stays idempotent.
        if not ChallengeLayout.query.filter_by(name="default").first():
            default_layout = ChallengeLayout(name="default", value={})
            db.session.add(default_layout)
            db.session.commit()
    
    plugin_name = "bulk_challenge_manager"
    blueprint = Blueprint(
        plugin_name,
        __name__,
        template_folder="templates",
        static_folder="assets",
        url_prefix="/plugins/bulk-challenge-manager"
    )
    
    @blueprint.route('/assets/<path:path>')
    def assets(path):
        return send_from_directory(os.path.join(dir_path, 'assets'), path)
    
    @blueprint.route("/admin", methods=["GET"])
    @admins_only
    def admin_page():
        return render_template("bulk_manager.html")
        
    # Route for the challenge map
    @blueprint.route("/map", methods=["GET"])
    @admins_only
    def challenge_map():
        return render_template("challenge_map.html")
    
    # API to retrieve the saved layout of challenges
    @blueprint.route("/api/challenge-layout", methods=["GET"])
    @admins_only
    def get_challenge_layout():
        try:
            # Retrieve the layout from the database
            layout = ChallengeLayout.query.filter_by(name="default").first()
            
            if layout and layout.value:
                return jsonify({
                    "success": True,
                    "layout": layout.value
                })
            else:
                return jsonify({
                    "success": True,
                    "layout": {}
                })
        except Exception as e:
            return jsonify({"success": False, "message": str(e)}), 500
    
    # API to save the challenge layout
    @blueprint.route("/api/challenge-layout", methods=["POST"])
    @admins_only
    def save_challenge_layout():
        try:
            data = request.json
            layout_data = data.get('layout', {})
            
            # Save to the database
            layout = ChallengeLayout.query.filter_by(name="default").first()
            if layout:
                layout.value = layout_data
            else:
                layout = ChallengeLayout(name="default", value=layout_data)
                db.session.add(layout)
            
            db.session.commit()
            
            return jsonify({"success": True, "message": "Layout saved successfully"})
        except Exception as e:
            db.session.rollback()
            return jsonify({"success": False, "message": str(e)}), 500
    
    @blueprint.route("/api/server-time", methods=["GET"])
    @admins_only
    def get_server_time():
        """Get current server time (UTC). The frontend renders it in the admin's local timezone."""
        try:
            now = utcnow()
            return jsonify({
                'success': True,
                'server_time': now.isoformat() + "Z",
                'server_time_formatted': now.strftime('%Y-%m-%d %H:%M:%S') + " UTC"
            })
        except Exception as e:
            return jsonify({'success': False, 'message': str(e)}), 500

    @blueprint.route("/api/challenges", methods=["GET"])
    @admins_only
    def get_challenges():
        """Get all challenges with their flags and penalty settings."""
        try:
            # Get query parameters for filtering
            category = request.args.get('category')
            search = request.args.get('search')
            state = request.args.get('state')
            
            # Base query
            query = Challenges.query
            
            # Apply filters if they exist
            if category:
                query = query.filter(Challenges.category == category)
            if state:
                query = query.filter(Challenges.state == state)
            if search:
                query = query.filter(or_(
                    Challenges.name.ilike(f'%{search}%'),
                    Challenges.description.ilike(f'%{search}%')
                ))
            
            # Get all challenges
            all_challenges = query.all()
            
            # Format response
            response = []
            for challenge in all_challenges:
                # Get flags for each challenge
                flags = Flags.query.filter_by(challenge_id=challenge.id).all()
                flag_data = []
                for flag in flags:
                    flag_data.append({
                        'id': flag.id,
                        'type': flag.type,
                        'content': flag.content,
                        'data': flag.data
                    })
                
                # Get penalty settings for this challenge
                penalty = ChallengePenalty.query.filter_by(challenge_id=challenge.id).first()
                penalty_data = None
                if penalty:
                    penalty_data = {
                        'enabled': penalty.enabled,
                        'penalty_type': penalty.penalty_type,
                        'penalty_value': penalty.penalty_value
                    }
                
                # Get bonus settings for this challenge
                bonus = ChallengeBonus.query.filter_by(challenge_id=challenge.id).first()
                bonus_data = None
                if bonus:
                    bonus_data = {
                        'enabled': bonus.enabled,
                        'bonus_type': bonus.bonus_type,
                        'bonus_value': bonus.bonus_value,
                        'bonus_solves': bonus.bonus_solves,
                        'bonus_decrement': bonus.bonus_decrement
                    }
                
                # Get availability settings for this challenge
                availability = ChallengeAvailability.query.filter_by(challenge_id=challenge.id).first()
                availability_data = None
                if availability and availability.available_at:
                    # Stored as naive UTC; flag it with "Z" so the frontend
                    # converts to the admin's local timezone for display.
                    availability_data = {
                        'available_at': availability.available_at.isoformat() + "Z"
                    }
                
                # Build challenge data
                challenge_data = {
                    'id': challenge.id,
                    'name': challenge.name,
                    'description': challenge.description,
                    'max_attempts': challenge.max_attempts,
                    'value': challenge.value,
                    'category': challenge.category,
                    'type': challenge.type,
                    'state': challenge.state,
                    'requirements': challenge.requirements,
                    'connection_info': challenge.connection_info,
                    'next_id': challenge.next_id,
                    'attribution': challenge.attribution,
                    'flags': flag_data,
                    'penalty': penalty_data,
                    'bonus': bonus_data,
                    'availability': availability_data
                }
                response.append(challenge_data)
            
            # Get all unique categories for filter dropdown
            categories = db.session.query(Challenges.category).distinct().all()
            categories = [c[0] for c in categories if c[0]]
            
            return jsonify({
                'success': True,
                'challenges': response,
                'categories': categories
            })
        except Exception as e:
            return jsonify({'success': False, 'message': str(e)}), 500
    
    @blueprint.route("/api/challenges/<int:challenge_id>", methods=["PUT"])
    @admins_only
    def update_challenge(challenge_id):
        """Update a single challenge."""
        try:
            challenge = Challenges.query.get(challenge_id)
            if not challenge:
                return jsonify({'success': False, 'message': 'Challenge not found'}), 404
            
            data = request.json
            
            # Update challenge fields
            if 'name' in data:
                challenge.name = data['name']
            if 'description' in data:
                challenge.description = data['description']
            if 'max_attempts' in data:
                challenge.max_attempts = data['max_attempts']
            if 'value' in data:
                challenge.value = data['value']
            if 'category' in data:
                challenge.category = data['category']
            if 'state' in data:
                challenge.state = data['state']
            
            if 'requirements' in data:
                if isinstance(data['requirements'], dict):
                    challenge.requirements = data['requirements']
                elif isinstance(data['requirements'], str):
                    try:
                        challenge.requirements = json.loads(data['requirements'])
                    except:
                        challenge.requirements = data['requirements']
                else:
                    challenge.requirements = data['requirements']
                    
            if 'connection_info' in data:
                challenge.connection_info = data['connection_info']
            if 'attribution' in data:
                challenge.attribution = data['attribution']
            
            # Handle penalty settings
            if 'penalty' in data:
                penalty_data = data['penalty']
                penalty = ChallengePenalty.query.filter_by(challenge_id=challenge.id).first()
                
                if penalty_data is None or (penalty_data.get('penalty_value', 0) == 0):
                    # Remove penalty if value is 0 or data is None
                    if penalty:
                        db.session.delete(penalty)
                else:
                    # Update or create penalty
                    if penalty:
                        penalty.enabled = penalty_data.get('enabled', True)
                        penalty.penalty_type = penalty_data.get('penalty_type', 'percentage')
                        penalty.penalty_value = penalty_data.get('penalty_value', 0)
                    else:
                        penalty = ChallengePenalty(
                            challenge_id=challenge.id,
                            enabled=penalty_data.get('enabled', True),
                            penalty_type=penalty_data.get('penalty_type', 'percentage'),
                            penalty_value=penalty_data.get('penalty_value', 0)
                        )
                        db.session.add(penalty)
            
            # Handle bonus settings
            if 'bonus' in data:
                bonus_data = data['bonus']
                bonus = ChallengeBonus.query.filter_by(challenge_id=challenge.id).first()
                
                if bonus_data is None or (bonus_data.get('bonus_value', 0) == 0):
                    # Remove bonus if value is 0 or data is None
                    if bonus:
                        db.session.delete(bonus)
                else:
                    # Update or create bonus
                    if bonus:
                        bonus.enabled = bonus_data.get('enabled', True)
                        bonus.bonus_type = bonus_data.get('bonus_type', 'percentage')
                        bonus.bonus_value = bonus_data.get('bonus_value', 0)
                        bonus.bonus_solves = bonus_data.get('bonus_solves', 3)
                        bonus.bonus_decrement = bonus_data.get('bonus_decrement', 0)
                    else:
                        bonus = ChallengeBonus(
                            challenge_id=challenge.id,
                            enabled=bonus_data.get('enabled', True),
                            bonus_type=bonus_data.get('bonus_type', 'percentage'),
                            bonus_value=bonus_data.get('bonus_value', 0),
                            bonus_solves=bonus_data.get('bonus_solves', 3),
                            bonus_decrement=bonus_data.get('bonus_decrement', 0)
                        )
                        db.session.add(bonus)
            
            # Handle availability settings
            if 'availability' in data:
                availability_data = data['availability']
                availability = ChallengeAvailability.query.filter_by(challenge_id=challenge.id).first()
                
                if availability_data is None or availability_data.get('available_at') is None:
                    # Remove availability if data is None
                    if availability:
                        db.session.delete(availability)
                else:
                    # Parse the datetime from local time input
                    available_at_str = availability_data.get('available_at')
                    if available_at_str:
                        # Frontend sends UTC ISO ("...Z"); store as naive UTC.
                        available_at = datetime.fromisoformat(available_at_str.replace('Z', ''))

                        # If the availability date is in the future, automatically set challenge to hidden
                        now = utcnow()
                        if available_at > now and challenge.state == 'visible':
                            challenge.state = 'hidden'
                            print(f"Auto-hiding challenge {challenge.name} - availability date is in future ({available_at} > {now})")
                            # We'll include this info in the response
                        
                        # Update or create availability
                        if availability:
                            availability.available_at = available_at
                        else:
                            availability = ChallengeAvailability(
                                challenge_id=challenge.id,
                                available_at=available_at
                            )
                            db.session.add(availability)
            
            if 'flags' in data:
                # Get current flags to be able to identify removed flags
                current_flags = Flags.query.filter_by(challenge_id=challenge.id).all()
                current_flag_ids = [flag.id for flag in current_flags]
                updated_flag_ids = []
                
                for flag_data in data['flags']:
                    if 'id' in flag_data and flag_data['id']:
                        # Update existing flag
                        flag_id = flag_data['id']
                        updated_flag_ids.append(flag_id)
                        flag = Flags.query.get(flag_id)
                        if flag:
                            if 'content' in flag_data:
                                flag.content = flag_data['content']
                            if 'type' in flag_data:
                                flag.type = flag_data['type']
                            # Make sure data is properly processed
                            if 'data' in flag_data:
                                # If data is empty string or None, it represents case_sensitive
                                # Only set to 'case_insensitive' when explicitly provided
                                if flag_data['data'] == 'case_insensitive':
                                    flag.data = 'case_insensitive'
                                else:
                                    flag.data = ''
                    else:
                        # Create new flag
                        new_flag = Flags(
                            challenge_id=challenge.id,
                            type=flag_data.get('type', 'static'),
                            content=flag_data.get('content', '')
                        )
                        
                        # Handle case sensitivity specifically
                        if flag_data.get('data') == 'case_insensitive':
                            new_flag.data = 'case_insensitive'
                        else:
                            new_flag.data = ''
                            
                        db.session.add(new_flag)
                
                # Remove flags that weren't in the update
                for flag_id in current_flag_ids:
                    if flag_id not in updated_flag_ids:
                        flag_to_delete = Flags.query.get(flag_id)
                        if flag_to_delete:
                            db.session.delete(flag_to_delete)
            
            db.session.commit()
            return jsonify({'success': True, 'message': 'Challenge updated successfully'})
        except Exception as e:
            db.session.rollback()
            return jsonify({'success': False, 'message': str(e)}), 500
    
    @blueprint.route("/api/flags/<int:flag_id>", methods=["DELETE"])
    @admins_only
    def delete_flag(flag_id):
        """Delete a flag."""
        try:
            flag = Flags.query.get(flag_id)
            if not flag:
                return jsonify({'success': False, 'message': 'Flag not found'}), 404
            
            db.session.delete(flag)
            db.session.commit()
            return jsonify({'success': True, 'message': 'Flag deleted successfully'})
        except Exception as e:
            db.session.rollback()
            return jsonify({'success': False, 'message': str(e)}), 500
    
    @blueprint.route("/api/bulk-update", methods=["PUT"])
    @admins_only
    def bulk_update_challenges():
        """Update multiple challenges at once."""
        try:
            data = request.json
            challenge_ids = data.get('challenge_ids', [])
            updates = data.get('updates', {})
            
            if not challenge_ids:
                return jsonify({'success': False, 'message': 'No challenge IDs provided'}), 400
            
            challenges = Challenges.query.filter(Challenges.id.in_(challenge_ids)).all()
            
            print(f"Bulk updating {len(challenges)} challenges with updates: {updates}")
            
            for challenge in challenges:
                # Handle category update
                if 'category' in updates:
                    challenge.category = updates['category']
                
                # Handle max_attempts update
                if 'max_attempts' in updates:
                    challenge.max_attempts = updates['max_attempts']
                
                # Handle value update - either absolute or relative
                if 'value' in updates:
                    value_data = updates['value']
                    if 'mode' in value_data:
                        if value_data['mode'] == 'absolute':
                            challenge.value = value_data['value']
                        elif value_data['mode'] == 'relative':
                            # For relative mode, add/subtract the specified amount
                            challenge.value = challenge.value + value_data['value']
                
                # Handle state update
                if 'state' in updates:
                    challenge.state = updates['state']
                
                # Handle penalty update
                if 'penalty' in updates:
                    penalty_data = updates['penalty']
                    penalty = ChallengePenalty.query.filter_by(challenge_id=challenge.id).first()
                    
                    if penalty_data is None or penalty_data.get('penalty_value', 0) == 0:
                        # Remove penalty if value is 0
                        if penalty:
                            db.session.delete(penalty)
                    else:
                        # Update or create penalty
                        if penalty:
                            penalty.enabled = penalty_data.get('enabled', True)
                            penalty.penalty_type = penalty_data.get('penalty_type', 'percentage')
                            penalty.penalty_value = penalty_data.get('penalty_value', 0)
                        else:
                            penalty = ChallengePenalty(
                                challenge_id=challenge.id,
                                enabled=penalty_data.get('enabled', True),
                                penalty_type=penalty_data.get('penalty_type', 'percentage'),
                                penalty_value=penalty_data.get('penalty_value', 0)
                            )
                            db.session.add(penalty)
                
                # Handle bonus update
                if 'bonus' in updates:
                    bonus_data = updates['bonus']
                    bonus = ChallengeBonus.query.filter_by(challenge_id=challenge.id).first()
                    
                    if bonus_data is None or bonus_data.get('bonus_value', 0) == 0:
                        # Remove bonus if value is 0
                        if bonus:
                            db.session.delete(bonus)
                    else:
                        # Update or create bonus
                        if bonus:
                            bonus.enabled = bonus_data.get('enabled', True)
                            bonus.bonus_type = bonus_data.get('bonus_type', 'percentage')
                            bonus.bonus_value = bonus_data.get('bonus_value', 0)
                            bonus.bonus_solves = bonus_data.get('bonus_solves', 3)
                            bonus.bonus_decrement = bonus_data.get('bonus_decrement', 0)
                        else:
                            bonus = ChallengeBonus(
                                challenge_id=challenge.id,
                                enabled=bonus_data.get('enabled', True),
                                bonus_type=bonus_data.get('bonus_type', 'percentage'),
                                bonus_value=bonus_data.get('bonus_value', 0),
                                bonus_solves=bonus_data.get('bonus_solves', 3),
                                bonus_decrement=bonus_data.get('bonus_decrement', 0)
                            )
                            db.session.add(bonus)
                
                # Handle availability update
                if 'availability' in updates:
                    availability_data = updates['availability']
                    availability = ChallengeAvailability.query.filter_by(challenge_id=challenge.id).first()
                    
                    if availability_data is None or availability_data.get('available_at') is None:
                        # Remove availability if data is None
                        if availability:
                            db.session.delete(availability)
                    else:
                        # Parse the datetime from local time input
                        available_at_str = availability_data.get('available_at')
                        if available_at_str:
                            # Frontend sends UTC ISO ("...Z"); store as naive UTC.
                            available_at = datetime.fromisoformat(available_at_str.replace('Z', ''))

                            # If the availability date is in the future, automatically set challenge to hidden
                            now = utcnow()
                            if available_at > now and challenge.state == 'visible':
                                challenge.state = 'hidden'
                                print(f"Auto-hiding challenge {challenge.name} - availability date is in future ({available_at} > {now})")
                            
                            # Update or create availability
                            if availability:
                                availability.available_at = available_at
                            else:
                                availability = ChallengeAvailability(
                                    challenge_id=challenge.id,
                                    available_at=available_at
                                )
                                db.session.add(availability)
                
                # Handle attribution update
                if 'attribution' in updates:
                    challenge.attribution = updates['attribution']
            
            db.session.commit()
            return jsonify({'success': True, 'message': f'Updated {len(challenges)} challenges'})
        except Exception as e:
            db.session.rollback()
            return jsonify({'success': False, 'message': str(e)}), 500
    
    # Penalty functionality
    def create_penalty(user, team, challenge, submission):
        """Create a penalty award for a failed attempt."""
        try:
            # Check if challenge has penalty settings
            penalty = ChallengePenalty.query.filter_by(challenge_id=challenge.id).first()
            
            if not penalty or not penalty.enabled or penalty.penalty_value == 0:
                return
            
            # Calculate penalty amount
            if penalty.penalty_type == "percentage":
                final_penalty = -int(challenge.value * penalty.penalty_value / 100)
            else:
                final_penalty = -penalty.penalty_value
            
            # Create award
            award = Awards(
                user_id=user.id if user else None,
                team_id=team.id if team else None,
                name=f"Penalty for failed attempt on {challenge.name}",
                description=f"Penalty for wrong answer",
                value=final_penalty,
                category="penalty"
            )
            
            db.session.add(award)
            db.session.commit()
            clear_standings()
        except Exception as e:
            print(f"Error creating penalty: {str(e)}")
    
    # Bonus functionality
    def create_bonus(user, team, challenge):
        """Create a bonus award for early solvers."""
        try:
            # Check if challenge has bonus settings
            bonus = ChallengeBonus.query.filter_by(challenge_id=challenge.id).first()
            
            if not bonus or not bonus.enabled or bonus.bonus_value == 0:
                return
            
            # Count existing solves, excluding the current solver
            from CTFd.models import Solves
            
            # Get all solves for this challenge
            if team:
                # In team mode, count unique teams that solved it (excluding current team)
                solve_count = db.session.query(Solves.team_id).filter(
                    Solves.challenge_id == challenge.id,
                    Solves.team_id != team.id
                ).distinct().count()
            else:
                # In user mode, count unique users that solved it (excluding current user)
                solve_count = db.session.query(Solves.user_id).filter(
                    Solves.challenge_id == challenge.id,
                    Solves.user_id != user.id
                ).distinct().count()
            
            # Check if this solve qualifies for bonus
            if solve_count >= bonus.bonus_solves:
                return
            
            # Calculate bonus amount based on solve position
            position = solve_count  # 0-based (first solver is position 0)
            bonus_reduction = position * bonus.bonus_decrement
            
            if bonus.bonus_type == "percentage":
                base_bonus = int(challenge.value * bonus.bonus_value / 100)
            else:
                base_bonus = bonus.bonus_value
            
            final_bonus = max(0, base_bonus - bonus_reduction)
            
            if final_bonus <= 0:
                return
            
            # Create the bonus award
            award = Awards(
                user_id=user.id if user else None,
                team_id=team.id if team else None,
                name=f"Early bird bonus - {challenge.name}",
                description=f"Bonus for being solver #{position + 1}",
                value=final_bonus,
                category=challenge.category,
                icon=None,
                requirements=None
            )
            
            db.session.add(award)
            db.session.commit()
            
            # Clear standings cache
            clear_standings()
        except Exception as e:
            print(f"Error creating bonus: {str(e)}")
    
    # Hook into challenge attempts to apply penalties and bonuses
    @app.after_request
    def apply_penalty_and_bonus_after_challenge_attempt(response):
        # Check if this is a challenge attempt
        if request.path == "/api/v1/challenges/attempt" and request.method == "POST":
            try:
                # Don't apply penalty in preview mode
                if request.args.get('preview'):
                    return response
                
                # Check if it's a failed attempt
                if response.status_code == 200:
                    response_data = json.loads(response.get_data(as_text=True))
                    
                    # Check the specific structure of the response
                    if response_data.get('success') and 'data' in response_data:
                        # Get request data
                        request_data = request.get_json() if request.is_json else request.form
                        challenge_id = request_data.get('challenge_id')
                        
                        # Get user and team
                        user = get_current_user()
                        team = get_current_team()
                        
                        # Get challenge
                        challenge = Challenges.query.filter_by(id=challenge_id).first()
                        
                        if challenge:
                            if response_data['data'].get('status') == 'incorrect':
                                # Create penalty for incorrect attempt
                                submission = request_data.get('submission', '')
                                create_penalty(user, team, challenge, submission)
                            elif response_data['data'].get('status') == 'correct':
                                # Create bonus for correct solve
                                create_bonus(user, team, challenge)
            except Exception as e:
                print(f"Error in penalty middleware: {str(e)}")
                # Don't modify response on error
        
        return response
    
    # Get flag types for dropdown
    @blueprint.route("/api/challenges/bonus-malus", methods=["GET"])
    @check_challenge_visibility
    @during_ctf_time_only
    def get_challenges_bonus_malus():
        """Get bonus/malus data for challenges the current user is allowed to see.

        Mirrors the visibility rules of the native /api/v1/challenges endpoint:
        respects challenge_visibility, CTF time window, hidden/locked state and
        per-challenge prerequisites. Challenges locked behind unmet prerequisites
        are skipped entirely so their existence and scoring settings are not leaked.
        """
        try:
            # Admins can request the full unfiltered view explicitly
            admin_view = is_admin() and request.args.get("view") == "admin"

            # Solves of the current user, used to resolve prerequisites
            if authed():
                user = get_current_user()
                user_solves = get_solve_ids_for_user_id(user_id=user.id)
            else:
                user_solves = set()

            # All existing challenge IDs, to discard prereqs pointing at deleted challenges
            all_challenge_ids = {
                c.id for c in Challenges.query.with_entities(Challenges.id).all()
            }

            # get_all_challenges already excludes hidden/locked challenges for non-admins
            challenges = get_all_challenges(admin=admin_view)

            response = {}
            for challenge in challenges:
                # Respect prerequisites: skip challenges the user cannot see yet.
                # Unlike the native endpoint we never anonymize-and-expose, because
                # leaking the ID + bonus/malus of a locked challenge is the bug here.
                if challenge.requirements and not admin_view:
                    requirements = challenge.requirements.get("prerequisites", [])
                    prereqs = set(requirements).intersection(all_challenge_ids)
                    if not (user_solves >= prereqs):
                        continue

                # Get penalty settings
                penalty = ChallengePenalty.query.filter_by(challenge_id=challenge.id).first()
                penalty_data = None
                if penalty and penalty.enabled:
                    penalty_data = {
                        'enabled': penalty.enabled,
                        'penalty_type': penalty.penalty_type,
                        'penalty_value': penalty.penalty_value
                    }
                
                # Get bonus settings
                bonus = ChallengeBonus.query.filter_by(challenge_id=challenge.id).first()
                bonus_data = None
                if bonus and bonus.enabled:
                    bonus_data = {
                        'enabled': bonus.enabled,
                        'bonus_type': bonus.bonus_type,
                        'bonus_value': bonus.bonus_value,
                        'bonus_solves': bonus.bonus_solves,
                        'bonus_decrement': bonus.bonus_decrement
                    }
                
                # Only add to response if there's bonus or penalty data
                if penalty_data or bonus_data:
                    response[challenge.id] = {
                        'penalty': penalty_data,
                        'bonus': bonus_data
                    }
            
            return jsonify({
                'success': True,
                'data': response
            })
        except Exception as e:
            return jsonify({'success': False, 'message': str(e)}), 500
    
    @blueprint.route("/api/flag-types", methods=["GET"])
    @admins_only
    def get_flag_types():
        """Get all available flag types."""
        from CTFd.plugins import get_plugin_names
        from CTFd.plugins.challenges import get_chal_class
        
        try:
            available_flag_types = ["static"]  # Default flag type
            
            # Gather flag types from plugins
            for plugin in get_plugin_names():
                try:
                    plugin_challenge = get_chal_class(plugin)
                    if hasattr(plugin_challenge, 'flag_types'):
                        available_flag_types.extend(plugin_challenge.flag_types)
                except:
                    pass
            
            # Remove duplicates
            available_flag_types = list(set(available_flag_types))
            
            return jsonify({
                'success': True,
                'types': available_flag_types
            })
        except Exception as e:
            return jsonify({'success': False, 'message': str(e)}), 500
    
    @blueprint.route("/api/theme-settings", methods=["GET"])
    @admins_only
    def get_theme_settings():
        """Get current theme settings."""
        try:
            from CTFd.models import Configs
            
            # Get theme_settings from config
            config = Configs.query.filter_by(key='theme_settings').first()
            
            if config and config.value:
                settings = json.loads(config.value)
            else:
                # Default settings
                settings = {
                    "challenge_window_size": "norm",
                    "challenge_category_order": "",
                    "challenge_order": "",
                    "use_builtin_code_highlighter": True
                }
            
            return jsonify({
                'success': True,
                'settings': settings
            })
        except Exception as e:
            return jsonify({'success': False, 'message': str(e)}), 500

    @blueprint.route("/api/theme-settings", methods=["PATCH"])
    @admins_only  
    def update_theme_settings():
        """Update theme settings."""
        try:
            from CTFd.models import Configs
            
            data = request.json
            if not data or 'settings' not in data:
                return jsonify({'success': False, 'message': 'No settings provided'}), 400
            
            new_settings = data['settings']
            
            # Get existing config or create new one
            config = Configs.query.filter_by(key='theme_settings').first()
            
            if config:
                config.value = json.dumps(new_settings)
            else:
                config = Configs(key='theme_settings', value=json.dumps(new_settings))
                db.session.add(config)
            
            db.session.commit()
            
            return jsonify({'success': True, 'message': 'Theme settings updated successfully'})
        except Exception as e:
            db.session.rollback()
            return jsonify({'success': False, 'message': str(e)}), 500
    
    @blueprint.route("/api/bonus-malus-display", methods=["GET"])
    def get_bonus_malus_display_setting():
        """Get bonus/malus display setting (accessible to all users)."""
        try:
            from CTFd.models import Configs
            
            # Get bonus_malus_display from config
            config = Configs.query.filter_by(key='bonus_malus_display').first()
            
            # Default is True if not set
            display_enabled = True
            if config and config.value:
                try:
                    display_enabled = json.loads(config.value).get('enabled', True)
                except:
                    display_enabled = bool(config.value)
            
            return jsonify({
                'success': True,
                'display_enabled': display_enabled
            })
        except Exception as e:
            return jsonify({'success': False, 'message': str(e)}), 500

    @blueprint.route("/api/bonus-malus-display", methods=["PATCH"])
    @admins_only
    def update_bonus_malus_display_setting():
        """Update bonus/malus display setting."""
        try:
            from CTFd.models import Configs
            
            data = request.json
            if not data or 'enabled' not in data:
                return jsonify({'success': False, 'message': 'No enabled setting provided'}), 400
            
            enabled = bool(data['enabled'])
            
            # Get existing config or create new one
            config = Configs.query.filter_by(key='bonus_malus_display').first()
            
            config_value = json.dumps({'enabled': enabled})
            
            if config:
                config.value = config_value
            else:
                config = Configs(key='bonus_malus_display', value=config_value)
                db.session.add(config)
            
            db.session.commit()
            
            return jsonify({'success': True, 'message': 'Bonus/Malus display setting updated successfully'})
        except Exception as e:
            db.session.rollback()
            return jsonify({'success': False, 'message': str(e)}), 500
    
    @blueprint.route("/api/check-availability", methods=["POST"])
    @admins_only
    def check_availability():
        """Check and update challenge visibility based on availability dates."""
        try:
            now = utcnow()
            updated_count = 0
            debug_info = []
            
            # Get all challenges with availability dates
            availabilities = ChallengeAvailability.query.all()
            debug_info.append(f"Found {len(availabilities)} challenges with availability dates")
            debug_info.append(f"Current server time: {now}")
            
            for availability in availabilities:
                challenge = Challenges.query.get(availability.challenge_id)
                debug_info.append(f"Challenge {challenge.name if challenge else 'Unknown'}: available_at={availability.available_at}, state={challenge.state if challenge else 'Unknown'}")
                
                if availability.available_at and availability.available_at <= now:
                    # Challenge should be visible
                    if challenge and challenge.state == 'hidden':
                        challenge.state = 'visible'
                        updated_count += 1
                        debug_info.append(f"✓ Making challenge {challenge.name} visible")
                    elif challenge:
                        debug_info.append(f"- Challenge {challenge.name} already visible")
                else:
                    debug_info.append(f"- Challenge {challenge.name if challenge else 'Unknown'} not yet ready (available in future)")
            
            db.session.commit()
            
            # Print debug info to console
            for info in debug_info:
                print(info)
            
            return jsonify({
                'success': True, 
                'message': f'Updated {updated_count} challenges to visible',
                'debug': debug_info
            })
        except Exception as e:
            db.session.rollback()
            return jsonify({'success': False, 'message': str(e)}), 500
    
    @blueprint.route("/api/debug-availability", methods=["GET"])
    @admins_only
    def debug_availability():
        """Debug route to inspect availability data."""
        try:
            now = utcnow()
            availabilities = ChallengeAvailability.query.all()
            
            debug_data = {
                'server_time': now.isoformat(),
                'availabilities': []
            }
            
            for availability in availabilities:
                challenge = Challenges.query.get(availability.challenge_id)
                debug_data['availabilities'].append({
                    'challenge_id': availability.challenge_id,
                    'challenge_name': challenge.name if challenge else 'Unknown',
                    'challenge_state': challenge.state if challenge else 'Unknown',
                    'available_at': availability.available_at.isoformat() if availability.available_at else None,
                    'available_at_raw': str(availability.available_at),
                    'is_past': availability.available_at <= now if availability.available_at else False,
                    'should_be_visible': (availability.available_at <= now and challenge and challenge.state == 'hidden') if availability.available_at else False
                })
            
            return jsonify({
                'success': True,
                'data': debug_data
            })
        except Exception as e:
            return jsonify({'success': False, 'message': str(e)}), 500
    
    # Hook to automatically reveal challenges whose availability date has passed.
    # Runs on challenge-facing routes only, and is throttled so it hits the DB at
    # most once per _AVAILABILITY_SWEEP_INTERVAL per worker instead of on every
    # single request (these routes are polled heavily during a CTF).
    @app.before_request
    def check_challenge_availability():
        if not (request.path.startswith('/challenges') or
                request.path.startswith('/api/v1/challenges') or
                request.path == '/'):
            return

        now = utcnow()
        last = _availability_sweep["last"]
        if last is not None and (now - last).total_seconds() < _AVAILABILITY_SWEEP_INTERVAL:
            return
        _availability_sweep["last"] = now

        try:
            # Only challenges whose unlock time has passed and are still hidden
            availabilities = ChallengeAvailability.query.filter(
                ChallengeAvailability.available_at <= now
            ).all()

            updated = False
            for availability in availabilities:
                challenge = Challenges.query.get(availability.challenge_id)
                if challenge and challenge.state == 'hidden':
                    challenge.state = 'visible'
                    updated = True
                    print(f"Auto-updating challenge {challenge.name} to visible")

            if updated:
                db.session.commit()
        except Exception as e:
            db.session.rollback()
            print(f"Error checking challenge availability: {str(e)}")
            # Don't break the request if there's an error
    
    app.register_blueprint(blueprint)
    
    # Register global scripts for all users
    from CTFd.plugins import register_plugin_script
    register_plugin_script('/plugins/bulk-challenge-manager/assets/js/bonus_malus_display.js')
    register_plugin_script('/plugins/bulk-challenge-manager/assets/js/submission_formatter.js')