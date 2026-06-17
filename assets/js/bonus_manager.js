const BonusManager = (function() {
    'use strict';
    
    let isInitialized = false;
    
    // DOM element cache
    let elements = {};
    
    function init() {
        if (isInitialized) return;
        
        // Cache common elements
        cacheElements();
        
        // Set up event handlers
        setupEventHandlers();
        
        isInitialized = true;
    }
    
    function cacheElements() {
        // Bulk edit elements
        elements.bulkBonusType = document.getElementById('bulk-bonus-type');
        elements.bulkBonusValue = document.getElementById('bulk-bonus-value');
        elements.bulkBonusUnit = document.getElementById('bulk-bonus-unit');
        elements.bulkBonusSolves = document.getElementById('bulk-bonus-solves');
        elements.bulkBonusDecrement = document.getElementById('bulk-bonus-decrement');
        elements.bulkBonusEnabled = document.getElementById('bulk-bonus-enabled');
        elements.enableBonusEdit = document.getElementById('enable-bonus-edit');
    }
    
    function setupEventHandlers() {
        // Bulk bonus type change
        if (elements.bulkBonusType) {
            elements.bulkBonusType.addEventListener('change', function() {
                updateBonusUnit(this.value, elements.bulkBonusUnit);
            });
        }
        
        // Enable/disable bonus edit
        if (elements.enableBonusEdit) {
            elements.enableBonusEdit.addEventListener('change', function() {
                const bonusControls = document.querySelectorAll('#bulk-bonus-type, #bulk-bonus-value, #bulk-bonus-solves, #bulk-bonus-decrement, #bulk-bonus-enabled');
                bonusControls.forEach(control => {
                    control.disabled = !this.checked;
                });
            });
        }
    }
    
    function updateBonusUnit(type, unitElement) {
        if (unitElement) {
            unitElement.textContent = type === 'percentage' ? '%' : 'pts';
        }
    }
    
    function formatBonusDisplay(bonus) {
        if (!bonus || !bonus.enabled || bonus.bonus_value === 0) {
            return '<span class="text-muted">None</span>';
        }
        
        const valueStr = bonus.bonus_type === 'percentage' 
            ? `${bonus.bonus_value}%` 
            : `${bonus.bonus_value}pts`;
        
        const solvesStr = bonus.bonus_solves > 1 
            ? `${bonus.bonus_solves} solves` 
            : '1 solve';
            
        const decrementStr = bonus.bonus_decrement > 0 
            ? ` (-${bonus.bonus_decrement})` 
            : '';
        
        return `<span class="text-success">+${valueStr} for first ${solvesStr}${decrementStr}</span>`;
    }
    
    function getBonusFromForm(form) {
        const enabled = form.querySelector('.challenge-bonus-enabled')?.checked ?? true;
        const type = form.querySelector('.challenge-bonus-type')?.value || 'percentage';
        const value = parseInt(form.querySelector('.challenge-bonus-value')?.value) || 0;
        const solves = parseInt(form.querySelector('.challenge-bonus-solves')?.value) || 3;
        const decrement = parseInt(form.querySelector('.challenge-bonus-decrement')?.value) || 0;
        
        return {
            enabled: enabled,
            bonus_type: type,
            bonus_value: value,
            bonus_solves: solves,
            bonus_decrement: decrement
        };
    }
    
    function getBulkBonusUpdate() {
        if (!elements.enableBonusEdit?.checked) {
            return null;
        }
        
        return {
            bonus: {
                enabled: elements.bulkBonusEnabled?.checked ?? true,
                bonus_type: elements.bulkBonusType?.value || 'percentage',
                bonus_value: parseInt(elements.bulkBonusValue?.value) || 0,
                bonus_solves: parseInt(elements.bulkBonusSolves?.value) || 3,
                bonus_decrement: parseInt(elements.bulkBonusDecrement?.value) || 0
            }
        };
    }
    
    function setupChallengeEditBonus(detailsRow) {
        const typeSelect = detailsRow.querySelector('.challenge-bonus-type');
        const unitSpan = detailsRow.querySelector('.challenge-bonus-unit');
        
        if (typeSelect && unitSpan) {
            // Set initial unit
            updateBonusUnit(typeSelect.value, unitSpan);
            
            // Update unit on type change
            typeSelect.addEventListener('change', function() {
                updateBonusUnit(this.value, unitSpan);
            });
        }
    }
    
    // Public API
    return {
        init: init,
        formatBonusDisplay: formatBonusDisplay,
        getBonusFromForm: getBonusFromForm,
        getBulkBonusUpdate: getBulkBonusUpdate,
        setupChallengeEditBonus: setupChallengeEditBonus
    };
})();

// Initialize when DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', BonusManager.init);
} else {
    BonusManager.init();
}