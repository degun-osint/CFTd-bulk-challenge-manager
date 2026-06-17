/**
 * Global Bonus/Malus Display Manager
 * Injects bonus/malus information into challenge displays across all themes
 */
(function() {
    'use strict';

    let bonusMalusData = {};
    let displayEnabled = true;
    let isInitialized = false;

    /**
     * Fetch bonus/malus display setting
     */
    async function fetchDisplaySetting() {
        try {
            const response = await fetch('/plugins/bulk-challenge-manager/api/bonus-malus-display');
            const data = await response.json();
            if (data.success) {
                displayEnabled = data.display_enabled;
            }
        } catch (error) {
            // Default to enabled if we can't fetch the setting
            displayEnabled = true;
        }
    }

    /**
     * Fetch bonus/malus data from the API
     */
    async function fetchBonusMalusData() {
        try {
            const response = await fetch('/plugins/bulk-challenge-manager/api/challenges/bonus-malus');
            const data = await response.json();
            if (data.success) {
                bonusMalusData = data.data;
                return true;
            } else {
                return false;
            }
        } catch (error) {
            return false;
        }
    }

    /**
     * Create bonus/malus display element
     */
    function createBonusMalusInfo(challengeId, challengeData) {
        if (!challengeData) return null;

        const container = document.createElement('div');
        container.className = 'bonus-malus-info text-center mt-1';
        container.style.cssText = 'font-size: 0.85rem; line-height: 1.3;';

        let content = '';

        // Bonus information
        if (challengeData.bonus && challengeData.bonus.enabled) {
            const bonus = challengeData.bonus;
            const bonusType = bonus.bonus_type === 'percentage' ? '%' : ' pts';
            const decrementText = bonus.bonus_decrement > 0 ? ` (-${bonus.bonus_decrement}${bonusType}/solve)` : '';
            content += `
                <div class="bonus-info text-success" style="margin: 2px 0;">
                    <i class="fas fa-star" style="font-size: 0.75rem;"></i>
                    <small>+${bonus.bonus_value}${bonusType} (first ${bonus.bonus_solves})${decrementText}</small>
                </div>
            `;
        }

        // Penalty information
        if (challengeData.penalty && challengeData.penalty.enabled) {
            const penalty = challengeData.penalty;
            const penaltyType = penalty.penalty_type === 'percentage' ? '%' : ' pts';
            content += `
                <div class="penalty-info text-danger" style="margin: 2px 0;">
                    <i class="fas fa-times-circle" style="font-size: 0.75rem;"></i>
                    <small>-${penalty.penalty_value}${penaltyType} per wrong</small>
                </div>
            `;
        }

        if (content) {
            container.innerHTML = content;
            container.setAttribute('data-challenge-id', challengeId);
            return container;
        }

        return null;
    }

    /**
     * Inject bonus/malus information into challenge modals only
     */
    function injectBonusMalusInfo(targetElement = document) {
        if (!displayEnabled || Object.keys(bonusMalusData).length === 0) {
            return;
        }

        // Only inject in challenge modals
        const modals = targetElement.matches && 
                      (targetElement.matches('.modal') || targetElement.matches('#challenge-window')) 
                      ? [targetElement] 
                      : Array.from(targetElement.querySelectorAll('.modal, #challenge-window'));
        
        modals.forEach(modal => {
            // Skip if already processed
            if (modal.querySelector('.bonus-malus-info')) {
                return;
            }

            // Try to get challenge ID from various sources
            let challengeId = modal.getAttribute('data-challenge-id');
            
            // Try to get from hidden input with ID "challenge-id" (CTFd Alpine.js structure)
            if (!challengeId) {
                const challengeIdInput = modal.querySelector('#challenge-id, .challenge-id, input[id="challenge-id"]');
                if (challengeIdInput) {
                    challengeId = challengeIdInput.value;
                }
            }
            
            // Try to get from Alpine.js x-init attribute
            if (!challengeId) {
                const alpineElement = modal.querySelector('[x-init*="id ="]');
                if (alpineElement) {
                    const xinit = alpineElement.getAttribute('x-init');
                    const match = xinit.match(/id\s*=\s*(\d+)/);
                    if (match) {
                        challengeId = match[1];
                    }
                }
            }
            
            // Try to get from submit button in modal
            if (!challengeId) {
                const submitBtn = modal.querySelector('button[type="submit"][value]');
                if (submitBtn) {
                    challengeId = submitBtn.getAttribute('value');
                }
            }
            
            // Try to get from form action
            if (!challengeId) {
                const form = modal.querySelector('form[action*="/challenges/"]');
                if (form) {
                    const match = form.action.match(/\/challenges\/(\d+)/);
                    if (match) challengeId = match[1];
                }
            }
            
            // Try from challenge attempt form (CTFd uses this)
            if (!challengeId) {
                const challengeForm = modal.querySelector('form[action*="attempt"]');
                if (challengeForm) {
                    const hiddenInput = challengeForm.querySelector('input[name="challenge_id"]');
                    if (hiddenInput) {
                        challengeId = hiddenInput.value;
                    }
                }
            }
            
            // Try from global CTFd challenge object (if available)
            if (!challengeId && typeof CTFd !== 'undefined' && CTFd.challenge && CTFd.challenge.id) {
                challengeId = CTFd.challenge.id;
            }
            
            if (challengeId && bonusMalusData[challengeId]) {
                const bonusMalusInfo = createBonusMalusInfo(challengeId, bonusMalusData[challengeId]);
                if (bonusMalusInfo) {
                    // Look specifically for the challenge-value element first
                    const challengeValueElement = modal.querySelector('.challenge-value');
                    
                    if (challengeValueElement) {
                        // Insert right after the challenge-value element
                        challengeValueElement.parentNode.insertBefore(bonusMalusInfo, challengeValueElement.nextSibling);
                    } else {
                        // Fallback: Find the best insertion point in the modal
                        const insertionPoints = [
                            modal.querySelector('.challenge-name'),
                            modal.querySelector('.modal-header h4'),
                            modal.querySelector('.modal-header h5'), 
                            modal.querySelector('.modal-header h6'),
                            modal.querySelector('.modal-title'),
                            modal.querySelector('.modal-body p:first-child'),
                            modal.querySelector('.modal-header'),
                            modal.querySelector('.modal-body')
                        ].filter(el => el); // Remove null elements
                        
                        if (insertionPoints.length > 0) {
                            const insertionPoint = insertionPoints[0];
                            
                            // If inserting after header elements, insert after
                            if (insertionPoint.matches && insertionPoint.matches('h1, h2, h3, h4, h5, h6, .modal-title, .modal-header, .challenge-name')) {
                                if (insertionPoint.parentNode) {
                                    insertionPoint.parentNode.insertBefore(bonusMalusInfo, insertionPoint.nextSibling);
                                }
                            } else {
                                // Otherwise insert inside the element
                                insertionPoint.appendChild(bonusMalusInfo);
                            }
                        }
                    }
                }
            }
        });

    }

    /**
     * Handle dynamic content changes (modals only)
     */
    function setupMutationObserver() {
        const observer = new MutationObserver((mutations) => {
            let shouldUpdate = false;
            let newElement = null;
            
            mutations.forEach((mutation) => {
                if (mutation.type === 'childList' && mutation.addedNodes.length > 0) {
                    for (const node of mutation.addedNodes) {
                        if (node.nodeType === Node.ELEMENT_NODE) {
                            // Detect modal only
                            if (node.matches && (
                                node.matches('.modal') ||
                                node.matches('#challenge-window') ||
                                node.matches('.modal-dialog')
                            )) {
                                shouldUpdate = true;
                                newElement = node;
                                break;
                            }
                        }
                    }
                }
                
                // Also check for attribute changes on modals
                if (mutation.type === 'attributes' && 
                    mutation.target.matches &&
                    (mutation.target.matches('.modal') || mutation.target.matches('#challenge-window'))) {
                    shouldUpdate = true;
                    newElement = mutation.target;
                }
            });

            if (shouldUpdate) {
                // Small delay to let DOM settle, then inject
                setTimeout(() => {
                    if (newElement) {
                        injectBonusMalusInfo(newElement);
                    } else {
                        injectBonusMalusInfo();
                    }
                }, 200);
            }
        });

        observer.observe(document.body, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['class', 'data-challenge-id', 'style']
        });
    }

    /**
     * Setup event listeners for CTFd-specific events
     */
    function setupCTFdEventListeners() {
        // Listen for modal show events (Bootstrap modals)
        document.addEventListener('shown.bs.modal', function(e) {
            setTimeout(() => {
                injectBonusMalusInfo(e.target);
            }, 100);
        });

        // Listen for modal content updates
        document.addEventListener('DOMContentLoaded', function() {
            // Check for any existing modals that might already be open
            const existingModals = document.querySelectorAll('.modal.show, #challenge-window');
            existingModals.forEach(modal => {
                injectBonusMalusInfo(modal);
            });
        });

        // Also listen for any CTFd-specific events if they exist
        if (typeof CTFd !== 'undefined') {
            // Hook into CTFd's challenge loading if possible
            const originalFetch = window.fetch;
            window.fetch = function(...args) {
                const promise = originalFetch.apply(this, args);
                
                // Check if this is a challenge request
                if (args[0] && args[0].includes('/api/v1/challenges/')) {
                    promise.then(() => {
                        // Delay to allow DOM to update
                        setTimeout(injectBonusMalusInfo, 500);
                    });
                }
                
                return promise;
            };
        }
    }

    /**
     * Initialize the bonus/malus display system
     */
    async function initialize() {
        if (isInitialized) return;
        
        
        // Load settings and data
        await fetchDisplaySetting();
        
        if (displayEnabled) {
            const dataLoaded = await fetchBonusMalusData();
            if (dataLoaded) {
                // Initial injection
                injectBonusMalusInfo();
                
                // Set up mutation observer for dynamic content
                setupMutationObserver();
                
                // Set up CTFd-specific event listeners
                setupCTFdEventListeners();
                
                // Re-inject periodically to catch any missed elements
                setInterval(injectBonusMalusInfo, 5000);
            }
        }
        
        isInitialized = true;
    }

    /**
     * Public API
     */
    window.BonusMalusDisplay = {
        refresh: async function() {
            await fetchDisplaySetting();
            if (displayEnabled) {
                await fetchBonusMalusData();
                // Remove existing bonus/malus info
                document.querySelectorAll('.bonus-malus-info').forEach(el => el.remove());
                injectBonusMalusInfo();
            } else {
                // Remove all bonus/malus displays
                document.querySelectorAll('.bonus-malus-info').forEach(el => el.remove());
            }
        },
        
        setDisplayEnabled: function(enabled) {
            displayEnabled = enabled;
            if (!enabled) {
                document.querySelectorAll('.bonus-malus-info').forEach(el => el.remove());
            } else {
                this.refresh();
            }
        },
        
        isEnabled: function() {
            return displayEnabled;
        }
    };

    // Initialize when DOM is ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initialize);
    } else {
        initialize();
    }

    // Handle page visibility changes (for SPAs)
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && displayEnabled) {
            setTimeout(injectBonusMalusInfo, 500);
        }
    });

})();