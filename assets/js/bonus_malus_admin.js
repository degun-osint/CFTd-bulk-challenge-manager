/**
 * Admin interface for bonus/malus display management
 */
(function() {
    'use strict';

    let currentDisplaySetting = true;

    /**
     * Helper to get CSRF token (same method as bulk_manager.js)
     */
    function getCsrfToken() {
        // First try to retrieve from the global CTFd variable
        if (typeof CTFd !== 'undefined' && CTFd.csrfToken) {
            return CTFd.csrfToken;
        }
        
        // Try to retrieve from the meta element
        const metaTag = document.querySelector('meta[name="csrf-token"]');
        if (metaTag) {
            return metaTag.getAttribute('content');
        }
        
        // Try to retrieve from the global 'init' variable
        if (typeof init !== 'undefined' && init.csrfNonce) {
            return init.csrfNonce;
        }
        
        // If no method works, display a warning
        console.warn('[BonusMalusAdmin] CSRF token not found. Requests may fail.');
        return '';
    }

    /**
     * Load current display setting
     */
    async function loadDisplaySetting() {
        try {
            const response = await fetch('/plugins/bulk-challenge-manager/api/bonus-malus-display');
            const data = await response.json();
            if (data.success) {
                currentDisplaySetting = data.display_enabled;
                updateToggleState();
                console.log('[BonusMalusAdmin] Display setting loaded:', currentDisplaySetting);
            }
        } catch (error) {
            console.error('[BonusMalusAdmin] Failed to load display setting:', error);
        }
    }

    /**
     * Update display setting
     */
    async function updateDisplaySetting(enabled) {
        try {
            const response = await fetch('/plugins/bulk-challenge-manager/api/bonus-malus-display', {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                    'CSRF-Token': getCsrfToken()
                },
                body: JSON.stringify({ enabled: enabled })
            });
            
            const data = await response.json();
            if (data.success) {
                currentDisplaySetting = enabled;
                console.log('[BonusMalusAdmin] Display setting updated:', enabled);
                
                // Show success message
                showNotification('Bonus/Malus display setting updated successfully!', 'success');
                
                // Refresh the global display if it exists
                if (window.BonusMalusDisplay) {
                    window.BonusMalusDisplay.setDisplayEnabled(enabled);
                }
            } else {
                console.error('[BonusMalusAdmin] Failed to update display setting:', data.message);
                showNotification('Failed to update display setting: ' + data.message, 'error');
                // Revert toggle state
                updateToggleState();
            }
        } catch (error) {
            console.error('[BonusMalusAdmin] Error updating display setting:', error);
            showNotification('Error updating display setting', 'error');
            // Revert toggle state
            updateToggleState();
        }
    }

    /**
     * Update toggle state in UI
     */
    function updateToggleState() {
        const toggle = document.getElementById('bonus-malus-display-toggle');
        if (toggle) {
            toggle.checked = currentDisplaySetting;
        }
    }

    /**
     * Show notification message
     */
    function showNotification(message, type = 'info') {
        // Create notification element
        const notification = document.createElement('div');
        notification.className = `alert alert-${type === 'success' ? 'success' : type === 'error' ? 'danger' : 'info'} alert-dismissible fade show`;
        notification.style.cssText = 'position: fixed; top: 20px; right: 20px; z-index: 9999; min-width: 300px;';
        notification.innerHTML = `
            ${message}
            <button type="button" class="close" data-dismiss="alert">
                <span>&times;</span>
            </button>
        `;

        document.body.appendChild(notification);

        // Auto-remove after 5 seconds
        setTimeout(() => {
            if (notification.parentNode) {
                notification.parentNode.removeChild(notification);
            }
        }, 5000);
    }

    /**
     * Initialize admin interface
     */
    function initialize() {
        console.log('[BonusMalusAdmin] Initializing admin interface...');

        // Load current setting
        loadDisplaySetting();

        // Set up toggle event listener
        const toggle = document.getElementById('bonus-malus-display-toggle');
        if (toggle) {
            toggle.addEventListener('change', (e) => {
                const enabled = e.target.checked;
                console.log('[BonusMalusAdmin] Toggle changed to:', enabled);
                updateDisplaySetting(enabled);
            });
        } else {
            console.warn('[BonusMalusAdmin] Toggle element not found');
        }

        // Prevent dropdown from closing when clicking on the toggle
        const dropdownMenu = document.querySelector('.dropdown-menu');
        if (dropdownMenu) {
            dropdownMenu.addEventListener('click', (e) => {
                // Don't stop propagation for the close button
                if (!e.target.closest('.close')) {
                    e.stopPropagation();
                }
            });
        }

        console.log('[BonusMalusAdmin] Admin interface initialized');
    }

    /**
     * Public API
     */
    window.BonusMalusAdmin = {
        refresh: loadDisplaySetting,
        getCurrentSetting: () => currentDisplaySetting,
        updateSetting: updateDisplaySetting
    };

    // Initialize when DOM is ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initialize);
    } else {
        initialize();
    }

})();