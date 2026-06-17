/**
 * Penalty Management Module for Bulk Challenge Manager
 * Handles all penalty-related functionality
 */

const PenaltyManager = (function() {
    'use strict';
    
    // Module state
    const state = {
        initialized: false
    };
    
    // DOM element references
    const elements = {};
    
    /**
     * Initialize the penalty manager
     */
    function init() {
        if (state.initialized) return;
        
        // Cache DOM elements
        cacheElements();
        
        // Setup event listeners
        setupEventListeners();
        
        state.initialized = true;
    }
    
    /**
     * Cache DOM elements for penalty controls
     */
    function cacheElements() {
        // Bulk edit penalty controls
        elements.enablePenaltyEdit = document.getElementById('enable-penalty-edit');
        elements.bulkPenaltyType = document.getElementById('bulk-penalty-type');
        elements.bulkPenaltyValue = document.getElementById('bulk-penalty-value');
        elements.bulkPenaltyEnabled = document.getElementById('bulk-penalty-enabled');
        elements.bulkPenaltyUnit = document.getElementById('bulk-penalty-unit');
    }
    
    /**
     * Setup event listeners for penalty controls
     */
    function setupEventListeners() {
        // Bulk edit penalty enable/disable
        if (elements.enablePenaltyEdit) {
            elements.enablePenaltyEdit.addEventListener('change', function() {
                const disabled = !this.checked;
                if (elements.bulkPenaltyType) elements.bulkPenaltyType.disabled = disabled;
                if (elements.bulkPenaltyValue) elements.bulkPenaltyValue.disabled = disabled;
                if (elements.bulkPenaltyEnabled) elements.bulkPenaltyEnabled.disabled = disabled;
            });
        }
        
        // Bulk penalty type change
        if (elements.bulkPenaltyType) {
            elements.bulkPenaltyType.addEventListener('change', function() {
                updatePenaltyUnit(this.value, elements.bulkPenaltyUnit);
            });
        }
    }
    
    /**
     * Update penalty unit display based on type
     */
    function updatePenaltyUnit(type, unitElement) {
        if (unitElement) {
            unitElement.textContent = type === 'percentage' ? '%' : 'pts';
        }
    }
    
    /**
     * Format penalty display for table
     */
    function formatPenaltyDisplay(penalty) {
        if (!penalty || penalty.penalty_value === 0) {
            return '<em class="text-muted">None</em>';
        }
        
        const penaltyValue = penalty.penalty_value;
        const penaltyType = penalty.penalty_type;
        const enabled = penalty.enabled;
        const penaltyText = penaltyType === 'percentage' ? `${penaltyValue}%` : `${penaltyValue} pts`;
        const badgeClass = enabled ? 'badge-warning' : 'badge-secondary';
        
        return `<span class="badge ${badgeClass}">${penaltyText}</span>`;
    }
    
    /**
     * Setup penalty controls in challenge edit form
     */
    function setupChallengeEditPenalty(form, challenge) {
        const penaltyEnabled = form.querySelector('.challenge-penalty-enabled');
        const penaltyType = form.querySelector('.challenge-penalty-type');
        const penaltyValue = form.querySelector('.challenge-penalty-value');
        const penaltyUnit = form.querySelector('.challenge-penalty-unit');
        
        if (!penaltyEnabled || !penaltyType || !penaltyValue) return;
        
        // Fix checkbox ID to be unique
        penaltyEnabled.id = `challenge-penalty-enabled-${challenge.id}`;
        const penaltyLabel = penaltyEnabled.nextElementSibling;
        if (penaltyLabel) {
            penaltyLabel.setAttribute('for', `challenge-penalty-enabled-${challenge.id}`);
        }
        
        // Set initial values
        if (challenge.penalty) {
            penaltyEnabled.checked = challenge.penalty.enabled;
            penaltyType.value = challenge.penalty.penalty_type;
            penaltyValue.value = challenge.penalty.penalty_value;
            updatePenaltyUnit(challenge.penalty.penalty_type, penaltyUnit);
        } else {
            penaltyEnabled.checked = true;
            penaltyType.value = 'percentage';
            penaltyValue.value = 0;
            updatePenaltyUnit('percentage', penaltyUnit);
        }
        
        // Add event listener for type change
        penaltyType.addEventListener('change', function() {
            updatePenaltyUnit(this.value, penaltyUnit);
        });
    }
    
    /**
     * Get penalty data from form
     */
    function getPenaltyFromForm(form) {
        const penaltyValue = parseInt(form.querySelector('[name="penalty_value"]')?.value) || 0;
        
        if (penaltyValue === 0) {
            return null;
        }
        
        return {
            enabled: form.querySelector('.challenge-penalty-enabled')?.checked ?? true,
            penalty_type: form.querySelector('[name="penalty_type"]')?.value || 'percentage',
            penalty_value: penaltyValue
        };
    }
    
    /**
     * Get bulk penalty update data
     */
    function getBulkPenaltyUpdate() {
        if (!elements.enablePenaltyEdit?.checked) {
            return null;
        }
        
        const penaltyValue = parseInt(elements.bulkPenaltyValue?.value) || 0;
        
        if (penaltyValue === 0) {
            return { penalty: null };
        }
        
        return {
            penalty: {
                enabled: elements.bulkPenaltyEnabled?.checked ?? true,
                penalty_type: elements.bulkPenaltyType?.value || 'percentage',
                penalty_value: penaltyValue
            }
        };
    }
    
    /**
     * Reset bulk penalty form
     */
    function resetBulkPenaltyForm() {
        if (elements.enablePenaltyEdit) elements.enablePenaltyEdit.checked = false;
        if (elements.bulkPenaltyType) {
            elements.bulkPenaltyType.value = 'percentage';
            elements.bulkPenaltyType.disabled = true;
        }
        if (elements.bulkPenaltyValue) {
            elements.bulkPenaltyValue.value = '';
            elements.bulkPenaltyValue.disabled = true;
        }
        if (elements.bulkPenaltyEnabled) {
            elements.bulkPenaltyEnabled.checked = true;
            elements.bulkPenaltyEnabled.disabled = true;
        }
        if (elements.bulkPenaltyUnit) {
            elements.bulkPenaltyUnit.textContent = '%';
        }
    }
    
    /**
     * Add penalty column to table row
     */
    function addPenaltyColumn(row, challenge, position = 7) {
        const penaltyCell = document.createElement('td');
        penaltyCell.innerHTML = formatPenaltyDisplay(challenge.penalty);
        
        // Insert at the specified position
        const cells = row.querySelectorAll('td');
        if (cells[position]) {
            row.insertBefore(penaltyCell, cells[position]);
        } else {
            row.appendChild(penaltyCell);
        }
    }
    
    /**
     * Update penalty display in table row
     */
    function updatePenaltyInRow(row, penalty) {
        // Find the penalty cell (should be the 7th column)
        const penaltyCell = row.querySelector('td:nth-child(7)');
        if (penaltyCell) {
            penaltyCell.innerHTML = formatPenaltyDisplay(penalty);
        }
    }
    
    // Public API
    return {
        init: init,
        formatPenaltyDisplay: formatPenaltyDisplay,
        setupChallengeEditPenalty: setupChallengeEditPenalty,
        getPenaltyFromForm: getPenaltyFromForm,
        getBulkPenaltyUpdate: getBulkPenaltyUpdate,
        resetBulkPenaltyForm: resetBulkPenaltyForm,
        addPenaltyColumn: addPenaltyColumn,
        updatePenaltyInRow: updatePenaltyInRow
    };
})();

// Initialize when DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', PenaltyManager.init);
} else {
    PenaltyManager.init();
}

// Export for use in other modules
window.PenaltyManager = PenaltyManager;