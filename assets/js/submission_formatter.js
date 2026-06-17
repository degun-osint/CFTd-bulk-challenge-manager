/**
 * Submission Formatter
 * Automatically formats submissions from custom challenge types for better display
 */
(function() {
    'use strict';

    let isInitialized = false;

    /**
     * Detect challenge type from modal content
     */
    function detectChallengeType(modal) {
        // Look for challenge type indicators
        if (modal.querySelector('[x-data="Challenge"]') && 
            modal.querySelector('#challenge-id')) {
            return 'generic';
        }
        return null;
    }

    /**
     * Get challenge ID from modal
     */
    function getChallengeId(modal) {
        // Try to get from hidden input with ID "challenge-id"
        const challengeIdInput = modal.querySelector('#challenge-id, .challenge-id');
        if (challengeIdInput) {
            return challengeIdInput.value;
        }
        
        // Try to get from Alpine.js x-init attribute
        const alpineElement = modal.querySelector('[x-init*="id ="]');
        if (alpineElement) {
            const xinit = alpineElement.getAttribute('x-init');
            const match = xinit.match(/id\s*=\s*(\d+)/);
            if (match) {
                return match[1];
            }
        }
        
        return null;
    }

    /**
     * Format submission based on challenge type
     */
    async function formatSubmission(challengeId, submissionValue) {
        // Try to get challenge info to determine type
        try {
            const response = await fetch(`/api/v1/challenges/${challengeId}`);
            const data = await response.json();
            
            if (data.success && data.data.type) {
                const challengeType = data.data.type;
                
                // Format based on challenge type
                switch (challengeType) {
                    case 'fill_blanks':
                        return await formatFillBlanksSubmission(submissionValue);
                    case 'geo_challenge':
                        return formatGeoSubmission(submissionValue);
                    default:
                        return submissionValue;
                }
            }
        } catch (error) {
            console.warn('[SubmissionFormatter] Could not determine challenge type:', error);
        }
        
        return submissionValue;
    }

    /**
     * Format fill blanks submission
     */
    async function formatFillBlanksSubmission(submissionValue) {
        try {
            const response = await fetch('/plugins/fill_blanks_challenges/api/format-submission', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ submission: submissionValue })
            });
            
            const data = await response.json();
            if (data.success) {
                return data.formatted;
            }
        } catch (error) {
            console.warn('[SubmissionFormatter] Error formatting fill blanks submission:', error);
        }
        
        // Fallback: try to parse locally
        try {
            const parsed = JSON.parse(submissionValue);
            if (typeof parsed === 'object') {
                const parts = [];
                for (let i = 0; i < Object.keys(parsed).length; i++) {
                    const value = parsed[i];
                    if (value && value.trim()) {
                        parts.push(`Blank ${i + 1}: ${value}`);
                    }
                }
                return parts.length > 0 ? parts.join(' | ') : 'Empty submission';
            }
        } catch (e) {
            // Not JSON, return as is
        }
        
        return submissionValue;
    }

    /**
     * Format geo submission
     */
    function formatGeoSubmission(submissionValue) {
        try {
            // Parse the lat:X,lon:Y format
            if (submissionValue.startsWith("lat:") && submissionValue.includes(",lon:")) {
                const parts = submissionValue.split(",lon:");
                const lat = parseFloat(parts[0].replace("lat:", ""));
                const lon = parseFloat(parts[1]);
                
                if (!isNaN(lat) && !isNaN(lon)) {
                    return `📍 Latitude: ${lat.toFixed(6)}, Longitude: ${lon.toFixed(6)}`;
                }
            }
        } catch (error) {
            // Fall through to default
        }
        
        return `📍 ${submissionValue}`;
    }

    /**
     * Process submission elements in modal
     */
    async function processSubmissions(modal) {
        const challengeId = getChallengeId(modal);
        if (!challengeId) return;

        // Find submission elements in various possible locations
        const submissionSelectors = [
            // Standard submissions tab
            '#challenge-submission-names td:first-child code',
            '#submissions td:first-child code',
            '.table td code',
            // Admin panel submissions
            '.challenge-submissions td code',
            // Any code elements that might contain submissions
            'tbody td code',
            'table code',
            // Also check for plain text that matches submission patterns
            'td:first-child', // Check first column of tables for raw submissions
        ];
        
        let processed = 0;
        
        for (const selector of submissionSelectors) {
            try {
                const elements = modal.querySelectorAll(selector);
                console.log(`[SubmissionFormatter] Found ${elements.length} elements with selector: ${selector}`);
                
                for (const element of elements) {
                    // Skip if already processed
                    if (element.hasAttribute('data-formatted')) continue;
                    
                    const originalText = element.textContent?.trim();
                    if (!originalText) continue;
                    
                    // Skip if it looks like it's already masked (contains *)
                    if (originalText.includes('*')) continue;
                    
                    // Skip if it doesn't look like a custom submission format
                    if (!isCustomSubmissionFormat(originalText)) continue;
                    
                    try {
                        const formattedText = await formatSubmission(challengeId, originalText);
                        if (formattedText !== originalText) {
                            element.textContent = formattedText;
                            element.setAttribute('data-formatted', 'true');
                            element.style.cssText = 'font-family: inherit; font-size: 0.9em; color: #495057;';
                            processed++;
                            console.log(`[SubmissionFormatter] Formatted: ${originalText} -> ${formattedText}`);
                        }
                    } catch (error) {
                        console.warn('[SubmissionFormatter] Error formatting submission:', error);
                    }
                }
            } catch (error) {
                // Ignore selector errors
            }
        }
        
        console.log(`[SubmissionFormatter] Processed ${processed} submissions in modal`);
    }

    /**
     * Check if text looks like a custom submission format
     */
    function isCustomSubmissionFormat(text) {
        // JSON format (fill_blanks)
        if (text.startsWith('{') && text.includes(':')) return true;
        
        // Geo coordinates format
        if (text.startsWith('lat:') && text.includes(',lon:')) return true;
        
        // Other patterns can be added here
        return false;
    }

    /**
     * Setup mutation observer for modals
     */
    function setupModalObserver() {
        const observer = new MutationObserver((mutations) => {
            mutations.forEach((mutation) => {
                if (mutation.type === 'childList') {
                    mutation.addedNodes.forEach((node) => {
                        if (node.nodeType === Node.ELEMENT_NODE) {
                            // Check if a modal was added
                            if (node.matches && node.matches('.modal, #challenge-window')) {
                                // Wait a bit for content to load
                                setTimeout(() => processSubmissions(node), 500);
                            } else if (node.querySelector) {
                                // Check if content was added to an existing modal
                                const modals = node.querySelectorAll('.modal, #challenge-window');
                                modals.forEach(modal => {
                                    setTimeout(() => processSubmissions(modal), 500);
                                });
                            }
                        }
                    });
                }
            });
        });

        observer.observe(document.body, {
            childList: true,
            subtree: true
        });
    }

    /**
     * Setup event listeners for modal events
     */
    function setupModalEventListeners() {
        // Listen for Bootstrap modal show events
        document.addEventListener('shown.bs.modal', function(e) {
            setTimeout(() => processSubmissions(e.target), 500);
        });

        // Listen for tab changes in modals (submissions tab)
        document.addEventListener('click', function(e) {
            if (e.target.matches && e.target.matches('.challenge-submissions, [data-bs-target="#submissions"]')) {
                const modal = e.target.closest('.modal, #challenge-window');
                if (modal) {
                    setTimeout(() => processSubmissions(modal), 300);
                }
            }
        });
    }

    /**
     * Debug function to inspect modal structure
     */
    function debugModalStructure(modal) {
        console.log('[SubmissionFormatter] Modal structure debug:');
        console.log('- Modal element:', modal);
        console.log('- Challenge ID:', getChallengeId(modal));
        
        // Look for nav tabs
        const navTabs = modal.querySelectorAll('.nav-tabs .nav-item, .nav li');
        console.log('- Nav tabs found:', navTabs.length);
        navTabs.forEach((tab, index) => {
            console.log(`  Tab ${index}:`, tab.textContent?.trim());
        });
        
        // Look for any table content
        const tables = modal.querySelectorAll('table');
        console.log('- Tables found:', tables.length);
        tables.forEach((table, index) => {
            console.log(`  Table ${index}:`, table.innerHTML?.substring(0, 200) + '...');
        });
        
        // Look for any elements with "submission" in text or attributes
        const submissionRelated = modal.querySelectorAll('[id*="submission"], [class*="submission"], .nav-link');
        console.log('- Submission-related elements:', submissionRelated.length);
        submissionRelated.forEach((el, index) => {
            console.log(`  Element ${index}:`, el.tagName, el.textContent?.trim(), el.id, el.className);
        });
    }

    /**
     * Initialize the submission formatter
     */
    function initialize() {
        if (isInitialized) return;

        setupModalObserver();
        setupModalEventListeners();
        
        // Process any existing modals
        const existingModals = document.querySelectorAll('.modal, #challenge-window');
        existingModals.forEach(modal => {
            debugModalStructure(modal);
            processSubmissions(modal);
        });

        isInitialized = true;
        console.log('[SubmissionFormatter] Initialized - open console and check a challenge to see debug info');
    }

    /**
     * Public API
     */
    window.SubmissionFormatter = {
        formatSubmission: formatSubmission,
        processModal: processSubmissions,
        refresh: function() {
            const modals = document.querySelectorAll('.modal, #challenge-window');
            modals.forEach(modal => processSubmissions(modal));
        }
    };

    // Initialize when DOM is ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initialize);
    } else {
        initialize();
    }

})();