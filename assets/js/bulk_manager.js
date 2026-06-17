document.addEventListener('DOMContentLoaded', function() {
    // DOM Elements
    const elements = {
        // Table elements
        challengesTable: document.getElementById('challenges-table'),
        challengesTbody: document.getElementById('challenges-tbody'),
        selectAllCheckbox: document.getElementById('select-all'),
        
        // Filter elements
        searchInput: document.getElementById('search-input'),
        categoryFilter: document.getElementById('category-filter'),
        stateFilter: document.getElementById('state-filter'),
        resetFiltersBtn: document.getElementById('reset-filters-btn'),
        
        // Bulk edit elements
        bulkEditForm: document.getElementById('bulk-edit-form'),
        selectedCount: document.getElementById('selected-count'),
        enableCategoryEdit: document.getElementById('enable-category-edit'),
        enableMaxAttemptsEdit: document.getElementById('enable-max-attempts-edit'),
        enableValueEdit: document.getElementById('enable-value-edit'),
        enableStateEdit: document.getElementById('enable-state-edit'),
        enableAvailabilityEdit: document.getElementById('enable-availability-edit'),
        enableAttributionEdit: document.getElementById('enable-attribution-edit'),
        bulkCategory: document.getElementById('bulk-category'),
        bulkMaxAttempts: document.getElementById('bulk-max-attempts'),
        bulkValue: document.getElementById('bulk-value'),
        valueEditMode: document.getElementById('value-edit-mode'),
        bulkState: document.getElementById('bulk-state'),
        bulkAvailability: document.getElementById('bulk-availability'),
        bulkAttribution: document.getElementById('bulk-attribution'),
        applyBulkEditBtn: document.getElementById('apply-bulk-edit-btn'),
        cancelBulkEditBtn: document.getElementById('cancel-bulk-edit-btn'),
        
        // Flag modal elements
        flagEditModal: document.getElementById('flag-edit-modal'),
        flagsContainer: document.getElementById('flags-container'),
        addFlagBtn: document.getElementById('add-flag-btn'),
        saveFlagsBtn: document.getElementById('save-flags-btn'),
        
        // Templates
        challengeDetailsTemplate: document.getElementById('challenge-details-template'),
        flagTemplate: document.getElementById('flag-template'),
        
        // Refresh button
        refreshBtn: document.getElementById('refresh-btn'),
        checkAvailabilityBtn: document.getElementById('check-availability-btn'),
        debugAvailabilityBtn: document.getElementById('debug-availability-btn'),
        serverTimeDisplay: document.getElementById('server-time-display')
    };
    
    // State
    let state = {
        challenges: [],
        flagTypes: ['static'],
        currentEditingChallenge: null,
        currentFlags: [],
        selectedChallenges: new Set(),
        filters: {
            search: '',
            category: '',
            state: ''
        }
    };
    
    // ===== Helper Functions =====
    
    /**
     * Formats the availability date for display
     */
    function formatAvailabilityDate(availability) {
        if (!availability || !availability.available_at) {
            return '<em class="text-muted">Not set</em>';
        }
        
        const date = new Date(availability.available_at);
        const now = new Date();
        
        // Format the date
        const options = { 
            year: 'numeric', 
            month: 'short', 
            day: 'numeric', 
            hour: '2-digit', 
            minute: '2-digit' 
        };
        const formattedDate = date.toLocaleString(undefined, options);
        
        // Add color coding based on whether it's in the future or past
        if (date > now) {
            return `<span class="text-warning">${formattedDate}</span>`;
        } else {
            return `<span class="text-success">${formattedDate}</span>`;
        }
    }
    
    /**
     * Converts a UTC ISO string (from the API, suffixed with "Z") into the
     * value expected by a datetime-local input, in the admin's local timezone.
     */
    function dateToDatetimeLocal(utcString) {
        if (!utcString) return '';
        const d = new Date(utcString);
        if (isNaN(d.getTime())) return '';
        const pad = n => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
               `T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }

    /**
     * Converts a datetime-local input value (admin's local time) into a UTC
     * ISO string for the API. Returns null for an empty value.
     */
    function datetimeLocalToUtc(localValue) {
        if (!localValue) return null;
        const d = new Date(localValue);
        if (isNaN(d.getTime())) return null;
        return d.toISOString();
    }
    
    // ===== Event Listeners =====
    
    // Filter listeners
    elements.searchInput.addEventListener('input', debounce(function() {
        state.filters.search = this.value.trim().toLowerCase();
        loadChallenges();
    }, 300));
    
    elements.categoryFilter.addEventListener('change', function() {
        state.filters.category = this.value;
        loadChallenges();
    });
    
    elements.stateFilter.addEventListener('change', function() {
        state.filters.state = this.value;
        loadChallenges();
    });
    
    elements.resetFiltersBtn.addEventListener('click', function() {
        elements.searchInput.value = '';
        elements.categoryFilter.value = '';
        elements.stateFilter.value = '';
        state.filters = { search: '', category: '', state: '' };
        loadChallenges();
    });
    
    // Select all checkbox
    elements.selectAllCheckbox.addEventListener('change', function() {
        const checkboxes = elements.challengesTbody.querySelectorAll('.challenge-checkbox');
        checkboxes.forEach(checkbox => {
            checkbox.checked = this.checked;
            const challengeId = parseInt(checkbox.getAttribute('data-id'));
            if (this.checked) {
                state.selectedChallenges.add(challengeId);
            } else {
                state.selectedChallenges.delete(challengeId);
            }
        });
        updateBulkEditVisibility();
    });
    
    // Bulk edit form checkbox listeners
    elements.enableCategoryEdit.addEventListener('change', function() {
        elements.bulkCategory.disabled = !this.checked;
    });
    
    elements.enableMaxAttemptsEdit.addEventListener('change', function() {
        elements.bulkMaxAttempts.disabled = !this.checked;
    });
    
    elements.enableValueEdit.addEventListener('change', function() {
        elements.bulkValue.disabled = !this.checked;
    });
    
    elements.enableStateEdit.addEventListener('change', function() {
        elements.bulkState.disabled = !this.checked;
    });
    
    elements.enableAvailabilityEdit.addEventListener('change', function() {
        elements.bulkAvailability.disabled = !this.checked;
    });
    
    elements.enableAttributionEdit.addEventListener('change', function() {
        elements.bulkAttribution.disabled = !this.checked;
    });
    
    // Add auto-hide logic to bulk availability input
    elements.bulkAvailability.addEventListener('change', function() {
        if (elements.enableAvailabilityEdit.checked && this.value) {
            const selectedDate = new Date(this.value);
            const now = new Date();
            
            if (selectedDate > now && elements.bulkState.value === 'visible') {
                elements.enableStateEdit.checked = true;
                elements.bulkState.disabled = false;
                elements.bulkState.value = 'hidden';
                showNotification('Challenges will be automatically set to hidden (future availability date)', 'info');
            }
        }
    });
    
    // Bulk edit buttons
    elements.cancelBulkEditBtn.addEventListener('click', function() {
        clearBulkEditForm();
    });
    
    elements.applyBulkEditBtn.addEventListener('click', function() {
        applyBulkEdit();
    });
    
    // Flag modal buttons
    elements.addFlagBtn.addEventListener('click', function() {
        addFlagToModal();
    });
    
    elements.saveFlagsBtn.addEventListener('click', function() {
        saveFlags();
    });
    
    // Refresh button
    elements.refreshBtn.addEventListener('click', function() {
        fetchChallenges();
    });
    
    // Check availability button
    elements.checkAvailabilityBtn.addEventListener('click', async function() {
        try {
            this.disabled = true;
            this.innerHTML = '<i class="fas fa-spinner fa-spin mr-1"></i> Checking...';
            
            const response = await fetch('/plugins/bulk-challenge-manager/api/check-availability', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                    'CSRF-Token': getCsrfToken()
                }
            });
            
            const data = await response.json();
            
            if (data.success) {
                showNotification(data.message, 'success');
                
                // Show debug info if available
                if (data.debug && data.debug.length > 0) {
                    console.log('Availability check debug info:');
                    data.debug.forEach(info => console.log(info));
                }
                
                // Reload challenges to show updated states
                await fetchChallenges();
            } else {
                showNotification(data.message || 'Error checking availability', 'danger');
            }
        } catch (error) {
            showNotification(`Error: ${error.message}`, 'danger');
        } finally {
            this.disabled = false;
            this.innerHTML = '<i class="fas fa-clock mr-1"></i> Check Availability';
        }
    });
    
    // Debug availability button
    elements.debugAvailabilityBtn.addEventListener('click', async function() {
        try {
            const response = await fetch('/plugins/bulk-challenge-manager/api/debug-availability', {
                method: 'GET',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                    'CSRF-Token': getCsrfToken()
                }
            });
            
            const data = await response.json();
            
            if (data.success) {
                console.log('=== AVAILABILITY DEBUG INFO ===');
                console.log('Server time:', data.data.server_time);
                console.log('Challenges with availability:');
                console.table(data.data.availabilities);
                
                const shouldBeVisible = data.data.availabilities.filter(a => a.should_be_visible);
                if (shouldBeVisible.length > 0) {
                    console.log('Challenges that should be visible but are hidden:');
                    console.table(shouldBeVisible);
                }
                
                showNotification('Debug info logged to console', 'info');
            } else {
                showNotification(data.message || 'Error getting debug info', 'danger');
            }
        } catch (error) {
            showNotification(`Error: ${error.message}`, 'danger');
        }
    });
    
    // ===== Functions =====
    
    /**
     * Updates server time display
     */
    async function updateServerTime() {
        try {
            const response = await fetch('/plugins/bulk-challenge-manager/api/server-time', {
                headers: {
                    'CSRF-Token': getCsrfToken()
                }
            });
            const data = await response.json();
            
            if (data.success) {
                // server_time is UTC ("...Z"); render it in the admin's local
                // timezone so it matches what they type into datetime-local inputs.
                const serverDate = new Date(data.server_time);
                const label = isNaN(serverDate.getTime())
                    ? data.server_time_formatted
                    : serverDate.toLocaleString();
                const timeDisplays = document.querySelectorAll('#server-time-display, .server-time-display');
                timeDisplays.forEach(display => {
                    display.textContent = label;
                    display.classList.add('text-info');
                });
            }
        } catch (error) {
            console.error('Error fetching server time:', error);
            const timeDisplays = document.querySelectorAll('#server-time-display, .server-time-display');
            timeDisplays.forEach(display => {
                display.textContent = 'Error loading server time';
                display.classList.add('text-danger');
            });
        }
    }
    
    /**
     * Fetches challenges from the server
     */
    async function fetchChallenges() {
        try {
            showLoadingIndicator();
            
            // Build the query string based on active filters
            const params = new URLSearchParams();
            if (state.filters.search) params.append('search', state.filters.search);
            if (state.filters.category) params.append('category', state.filters.category);
            if (state.filters.state) params.append('state', state.filters.state);
            
            const response = await fetch(`/plugins/bulk-challenge-manager/api/challenges?${params.toString()}`);
            const data = await response.json();
            
            if (data.success) {
                state.challenges = data.challenges;
                
                // Update category filter options
                if (data.categories && data.categories.length > 0) {
                    updateCategoryOptions(data.categories);
                }
                
                renderChallenges();
            } else {
                showError(data.message || 'Error loading challenges');
            }
        } catch (error) {
            showError(`Error fetching challenges: ${error.message}`);
        }
    }
    
    /**
     * Updates the category filter dropdown with available categories
     */
    function updateCategoryOptions(categories) {
        const categoryFilter = elements.categoryFilter;
        const currentValue = categoryFilter.value;
        
        // Clear existing options except the first one
        while (categoryFilter.options.length > 1) {
            categoryFilter.remove(1);
        }
        
        // Add new options
        categories.forEach(category => {
            const option = document.createElement('option');
            option.value = category;
            option.textContent = category;
            categoryFilter.appendChild(option);
        });
        
        // Restore selected value if it exists in the new options
        if (currentValue && categories.includes(currentValue)) {
            categoryFilter.value = currentValue;
        }
    }
    
    
    /**
     * Renders the challenges in the table
     */
    function renderChallenges() {
        elements.challengesTbody.innerHTML = '';
        
        if (state.challenges.length === 0) {
            const emptyRow = document.createElement('tr');
            emptyRow.innerHTML = `
                <td colspan="11" class="text-center py-4">
                    <em>No challenges found. Try adjusting your filters.</em>
                </td>
            `;
            elements.challengesTbody.appendChild(emptyRow);
            return;
        }
        
        state.challenges.forEach(challenge => {
            const row = document.createElement('tr');
            row.setAttribute('data-id', challenge.id);
            row.className = 'challenge-row';
            
            // Determine if this challenge is selected
            const isSelected = state.selectedChallenges.has(challenge.id);
            
            row.innerHTML = `
                <td>
                    <div class="custom-control custom-checkbox">
                        <input type="checkbox" class="custom-control-input challenge-checkbox" 
                            id="challenge-${challenge.id}" data-id="${challenge.id}" 
                            ${isSelected ? 'checked' : ''}>
                        <label class="custom-control-label" for="challenge-${challenge.id}"></label>
                    </div>
                </td>
                <td>${challenge.id}</td>
                <td>${escapeHtml(challenge.name)}</td>
                <td>${escapeHtml(challenge.category || '')}</td>
                <td>${challenge.value}</td>
                <td>${challenge.max_attempts || 'Unlimited'}</td>
                <td>${PenaltyManager.formatPenaltyDisplay(challenge.penalty)}</td>
                <td>${BonusManager.formatBonusDisplay(challenge.bonus)}</td>
                <td>
                    <span class="badge badge-${challenge.state === 'visible' ? 'success' : 'secondary'}">
                        ${challenge.state}
                    </span>
                </td>
                <td>${formatAvailabilityDate(challenge.availability)}</td>
                <td>
                    <button class="btn btn-sm btn-primary edit-btn" data-id="${challenge.id}">
                        <i class="fas fa-edit"></i>
                    </button>
                    <a href="/admin/challenges/${challenge.id}" class="btn btn-sm btn-info" target="_blank">
                        <i class="fas fa-external-link-alt"></i>
                    </a>
                </td>
            `;
            
            elements.challengesTbody.appendChild(row);
            
            // Add event listener to the checkbox
            const checkbox = row.querySelector('.challenge-checkbox');
            checkbox.addEventListener('change', function() {
                const id = parseInt(this.getAttribute('data-id'));
                if (this.checked) {
                    state.selectedChallenges.add(id);
                } else {
                    state.selectedChallenges.delete(id);
                }
                updateBulkEditVisibility();
            });
            
            // Add event listener to the edit button
            const editBtn = row.querySelector('.edit-btn');
            editBtn.addEventListener('click', function() {
                const id = parseInt(this.getAttribute('data-id'));
                toggleChallengeDetails(id);
            });
        });
        
        // Update the "select all" checkbox state
        updateSelectAllCheckbox();
    }
    
    /**
     * Toggles the expanded details row for a challenge
     */
    function toggleChallengeDetails(challengeId) {
        const challenge = state.challenges.find(c => c.id === challengeId);
        if (!challenge) return;
        
        // Remove any existing details rows
        elements.challengesTbody.querySelectorAll('.challenge-details').forEach(el => el.remove());
        
        // Find the challenge row
        const challengeRow = elements.challengesTbody.querySelector(`tr[data-id="${challengeId}"]`);
        if (!challengeRow) return;
        
        // Check if a details row already exists, in which case we're toggling off
        const nextRow = challengeRow.nextElementSibling;
        if (nextRow && nextRow.classList.contains('challenge-details')) {
            nextRow.remove();
            return;
        }
        
        // Clone the details template
        const detailsTemplate = elements.challengeDetailsTemplate.content.cloneNode(true);
        const detailsRow = detailsTemplate.querySelector('.challenge-details');
        
        // Fill in the form fields
        const form = detailsRow.querySelector('.challenge-edit-form');
        form.querySelector('.challenge-id').value = challenge.id;
        form.querySelector('.challenge-name').value = challenge.name;
        form.querySelector('.challenge-category').value = challenge.category || '';
        form.querySelector('.challenge-value').value = challenge.value;
        form.querySelector('.challenge-max-attempts').value = challenge.max_attempts || 0;
        form.querySelector('.challenge-description').value = challenge.description || '';
        form.querySelector('.challenge-connection-info').value = challenge.connection_info || '';
        form.querySelector('.challenge-attribution').value = challenge.attribution || '';
        form.querySelector('.challenge-state').value = challenge.state;
        
        // Set availability date
        const availabilityInput = form.querySelector('.challenge-availability');
        if (challenge.availability && challenge.availability.available_at) {
            availabilityInput.value = dateToDatetimeLocal(challenge.availability.available_at);
        }
        
        // Add event listener to availability input for auto-hiding logic
        availabilityInput.addEventListener('change', function() {
            const selectedDate = new Date(this.value);
            const now = new Date();
            const stateSelect = form.querySelector('.challenge-state');
            
            if (selectedDate > now && stateSelect.value === 'visible') {
                stateSelect.value = 'hidden';
                showNotification('Challenge automatically set to hidden (future availability date)', 'info');
            }
        });
        
        PenaltyManager.setupChallengeEditPenalty(form, challenge);
        setupChallengeEditBonus(form, challenge);
        
        // Update flags summary
        updateFlagsSummary(form.querySelector('.flags-summary'), challenge.flags || []);
        
        // Add event listeners
        form.addEventListener('submit', function(e) {
            e.preventDefault();
            saveChallenge(this);
        });
        
        form.querySelector('.cancel-edit-btn').addEventListener('click', function() {
            detailsRow.remove();
        });
        
        form.querySelector('.edit-flags-btn').addEventListener('click', function() {
            openFlagModal(challenge);
        });
        
        // Update server time in the details form
        updateServerTime();
        
        // Insert the details row after the challenge row
        challengeRow.after(detailsRow);
    }

    
    /**
     * Opens the flag edit modal for a challenge
     */
    function openFlagModal(challenge) {
        state.currentEditingChallenge = challenge;
        state.currentFlags = [...(challenge.flags || [])];
        
        renderFlagsInModal();
        
        $(elements.flagEditModal).modal('show');
    }
    
    /**
     * Renders flags in the modal
     */
    function renderFlagsInModal() {
        elements.flagsContainer.innerHTML = '';
        
        if (state.currentFlags.length === 0) {
            elements.flagsContainer.innerHTML = '<div class="alert alert-info">No flags defined yet. Click "Add Flag" to add one.</div>';
            return;
        }
        
        state.currentFlags.forEach((flag, index) => {
            const flagElement = createFlagElement(flag, index);
            elements.flagsContainer.appendChild(flagElement);
        });
    }
    
    /**
     * Updates the createFlagElement function to handle the case sensitivity dropdown
     * This function should replace the existing createFlagElement function in bulk_manager.js
     */
    function createFlagElement(flag, index) {
        const template = elements.flagTemplate.content.cloneNode(true);
        const flagElement = template.querySelector('.flag-item');
        
        const titleSpan = flagElement.querySelector('.flag-title');
        titleSpan.textContent = `Flag ${index + 1}`;
        
        const idInput = flagElement.querySelector('.flag-id');
        idInput.value = flag.id || '';
        
        const typeSelect = flagElement.querySelector('.flag-type');
        typeSelect.value = flag.type || 'static';
        
        const contentInput = flagElement.querySelector('.flag-content');
        contentInput.value = flag.content || '';
        
        const dataSelect = flagElement.querySelector('.flag-data');
        // If data is "case_insensitive", select this option, otherwise leave the default value (case_sensitive)
        if (flag.data === 'case_insensitive') {
            dataSelect.value = 'case_insensitive';
        } else {
            dataSelect.value = ''; // Empty value represents case_sensitive 
        }
        
        const removeBtn = flagElement.querySelector('.remove-flag-btn');
        removeBtn.addEventListener('click', function() {
            flagElement.remove();
            state.currentFlags.splice(index, 1);
            renderFlagsInModal(); // Re-render to update indices
        });
        
        // Event listeners for flag changes
        contentInput.addEventListener('input', function() {
            state.currentFlags[index].content = this.value;
        });
        
        typeSelect.addEventListener('change', function() {
            state.currentFlags[index].type = this.value;
        });
        
        dataSelect.addEventListener('change', function() {
            state.currentFlags[index].data = this.value;
        });
        
        return flagElement;
    }

    /**
     * Updates the display of flags in the summary
     * This function should replace updateFlagsSummary
     */
    function updateFlagsSummary(container, flags) {
        if (!flags || flags.length === 0) {
            container.innerHTML = '<em>No flags defined</em>';
            return;
        }
        
        container.innerHTML = '';
        flags.forEach(flag => {
            const flagElement = document.createElement('div');
            flagElement.className = 'flag-summary-item';
            
            // Add case sensitivity information
            const caseSensitivity = flag.data === 'case_insensitive' ? 
                '<span class="badge badge-secondary mr-1">case insensitive</span>' : 
                '<span class="badge badge-warning mr-1">case sensitive</span>';
            
            flagElement.innerHTML = `
                <span class="badge badge-info mr-1">${flag.type}</span>
                ${caseSensitivity}
                <code>${escapeHtml(flag.content)}</code>
            `;
            container.appendChild(flagElement);
        });
    }

    /**
     * Adds a new flag to the modal (updated version)
     */
    function addFlagToModal() {
        const newFlag = {
            type: 'static',
            content: '',
            data: '' // By default, case sensitive (empty field)
        };
        
        state.currentFlags.push(newFlag);
        renderFlagsInModal();
        
        // Scroll to the bottom of the container
        elements.flagsContainer.scrollTop = elements.flagsContainer.scrollHeight;
    }
    
    /**
     * Saves the flags from the modal to the challenge
     */
    function saveFlags() {
        // Check if flags have content
        const emptyFlags = state.currentFlags.filter(flag => !flag.content.trim());
        if (emptyFlags.length > 0) {
            alert('All flags must have content');
            return;
        }
        
        // Update the challenge object with the new flags
        const challenge = state.challenges.find(c => c.id === state.currentEditingChallenge.id);
        if (challenge) {
            challenge.flags = [...state.currentFlags];
            
            // Update any open challenge details with the new flags
            const challengeRow = elements.challengesTbody.querySelector(`tr[data-id="${challenge.id}"]`);
            if (challengeRow) {
                const nextRow = challengeRow.nextElementSibling;
                if (nextRow && nextRow.classList.contains('challenge-details')) {
                    const flagsSummary = nextRow.querySelector('.flags-summary');
                    updateFlagsSummary(flagsSummary, challenge.flags);
                }
            }
        }
        
        // Close the modal
        $(elements.flagEditModal).modal('hide');
    }
    
    /**
     * Saves a challenge
     */
    async function saveChallenge(form) {
        try {
            const formData = new FormData(form);
            const challengeId = parseInt(formData.get('id'));
            
            const challenge = state.challenges.find(c => c.id === challengeId);
            if (!challenge) return;
            
            // Update challenge with form data
            challenge.name = formData.get('name');
            challenge.category = formData.get('category');
            challenge.value = parseInt(formData.get('value'));
            challenge.max_attempts = parseInt(formData.get('max_attempts'));
            challenge.description = formData.get('description');
            challenge.connection_info = formData.get('connection_info');
            challenge.attribution = formData.get('attribution');
            challenge.state = formData.get('state');
            
            // Get availability date
            const availabilityValue = formData.get('availability');
            if (availabilityValue) {
                challenge.availability = {
                    available_at: datetimeLocalToUtc(availabilityValue)  // local input -> UTC
                };
            } else {
                challenge.availability = null;
            }
            
            // Get penalty data
            challenge.penalty = PenaltyManager.getPenaltyFromForm(form);
            // Get bonus data
            challenge.bonus = BonusManager.getBonusFromForm(form);
            
            // Send update to server
            const response = await fetch(`/plugins/bulk-challenge-manager/api/challenges/${challengeId}`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                    'CSRF-Token': getCsrfToken()
                },
                body: JSON.stringify(challenge)
            });
            
            const data = await response.json();
            
            if (data.success) {
                // Find and update the challenge row
                const row = elements.challengesTbody.querySelector(`tr[data-id="${challengeId}"]`);
                if (row) {
                    row.querySelector('td:nth-child(3)').textContent = challenge.name;
                    row.querySelector('td:nth-child(4)').textContent = challenge.category || '';
                    row.querySelector('td:nth-child(5)').textContent = challenge.value;
                    row.querySelector('td:nth-child(6)').textContent = challenge.max_attempts || 'Unlimited';
                    
                    const stateTag = row.querySelector('td:nth-child(9) .badge');
                    if (stateTag) {
                        stateTag.className = `badge badge-${challenge.state === 'visible' ? 'success' : 'secondary'}`;
                        stateTag.textContent = challenge.state;
                    }
                    
                    // Update availability date
                    row.querySelector('td:nth-child(10)').innerHTML = formatAvailabilityDate(challenge.availability);
                    
                    // Update penalty and bonus displays
                    PenaltyManager.updatePenaltyInRow(row, challenge.penalty);
                    updateBonusInRow(row, challenge.bonus);
                }
                
                // Remove the details row
                const detailsRow = row.nextElementSibling;
                if (detailsRow && detailsRow.classList.contains('challenge-details')) {
                    detailsRow.remove();
                }
                
                // Show success notification
                showNotification('Challenge updated successfully', 'success');
            } else {
                showNotification(data.message || 'Error updating challenge', 'danger');
            }
        } catch (error) {
            showNotification(`Error saving challenge: ${error.message}`, 'danger');
        }
    }
    
    /**
     * Updates bulk edit form visibility based on selection
     */
    function updateBulkEditVisibility() {
        const selectedCount = state.selectedChallenges.size;
        elements.selectedCount.textContent = selectedCount;
        
        if (selectedCount > 0) {
            elements.bulkEditForm.classList.remove('d-none');
        } else {
            elements.bulkEditForm.classList.add('d-none');
        }
    }
    
    /**
     * Updates the "select all" checkbox state
     */
    function updateSelectAllCheckbox() {
        const checkboxes = elements.challengesTbody.querySelectorAll('.challenge-checkbox');
        const checkedCount = elements.challengesTbody.querySelectorAll('.challenge-checkbox:checked').length;
        
        if (checkboxes.length === 0) {
            elements.selectAllCheckbox.checked = false;
            elements.selectAllCheckbox.indeterminate = false;
        } else if (checkedCount === 0) {
            elements.selectAllCheckbox.checked = false;
            elements.selectAllCheckbox.indeterminate = false;
        } else if (checkedCount === checkboxes.length) {
            elements.selectAllCheckbox.checked = true;
            elements.selectAllCheckbox.indeterminate = false;
        } else {
            elements.selectAllCheckbox.checked = false;
            elements.selectAllCheckbox.indeterminate = true;
        }
    }
    
    /**
     * Clears the bulk edit form
     */
    function clearBulkEditForm() {
        // Clear selected challenges
        state.selectedChallenges.clear();
        
        // Uncheck all challenge checkboxes
        elements.challengesTbody.querySelectorAll('.challenge-checkbox').forEach(checkbox => {
            checkbox.checked = false;
        });
        
        // Uncheck bulk edit form checkboxes
        elements.enableCategoryEdit.checked = false;
        elements.enableMaxAttemptsEdit.checked = false;
        elements.enableValueEdit.checked = false;
        elements.enableStateEdit.checked = false;
        elements.enableAvailabilityEdit.checked = false;
        elements.enableAttributionEdit.checked = false;
        
        // Disable form inputs
        elements.bulkCategory.disabled = true;
        elements.bulkMaxAttempts.disabled = true;
        elements.bulkValue.disabled = true;
        elements.bulkState.disabled = true;
        elements.bulkAvailability.disabled = true;
        elements.bulkAttribution.disabled = true;
        
        // Reset form values
        elements.bulkCategory.value = '';
        elements.bulkMaxAttempts.value = '';
        elements.bulkValue.value = '';
        elements.valueEditMode.value = 'absolute';
        elements.bulkState.value = 'visible';
        elements.bulkAvailability.value = '';
        elements.bulkAttribution.value = '';
        
        // Hide the form
        elements.bulkEditForm.classList.add('d-none');
        PenaltyManager.resetBulkPenaltyForm();

        
        // Update "select all" checkbox state
        updateSelectAllCheckbox();
    }
    
    /**
     * Applies the bulk edit changes
     */
    async function applyBulkEdit() {
        try {
            if (state.selectedChallenges.size === 0) {
                showNotification('No challenges selected', 'warning');
                return;
            }
            
            // Prepare updates object
            const updates = {};
            
            if (elements.enableCategoryEdit.checked && elements.bulkCategory.value.trim()) {
                updates.category = elements.bulkCategory.value.trim();
            }
            
            if (elements.enableMaxAttemptsEdit.checked) {
                updates.max_attempts = parseInt(elements.bulkMaxAttempts.value) || 0;
            }
            
            if (elements.enableValueEdit.checked) {
                const value = parseInt(elements.bulkValue.value) || 0;
                updates.value = {
                    mode: elements.valueEditMode.value,
                    value: value
                };
            }
            
            if (elements.enableStateEdit.checked) {
                updates.state = elements.bulkState.value;
            }
            
            if (elements.enableAvailabilityEdit.checked) {
                const availabilityValue = elements.bulkAvailability.value;
                if (availabilityValue) {
                    updates.availability = {
                        available_at: datetimeLocalToUtc(availabilityValue)  // local input -> UTC
                    };
                } else {
                    updates.availability = null;
                }
            }
            
            if (elements.enableAttributionEdit.checked && elements.bulkAttribution.value.trim()) {
                updates.attribution = elements.bulkAttribution.value.trim();
            }
            
            // Add penalty update if enabled - MOVED BEFORE THE CHECK
            const penaltyUpdate = PenaltyManager.getBulkPenaltyUpdate();
            if (penaltyUpdate) {
                Object.assign(updates, penaltyUpdate);
            }
            
            // Add bonus update if enabled
            const bonusUpdate = BonusManager.getBulkBonusUpdate();
            if (bonusUpdate) {
                Object.assign(updates, bonusUpdate);
            }
            
            // Check if there are any changes AFTER adding penalty
            if (Object.keys(updates).length === 0) {
                showNotification('No changes to apply', 'warning');
                return;
            }
            
            // Send update to server
            const response = await fetch('/plugins/bulk-challenge-manager/api/bulk-update', {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                    'CSRF-Token': getCsrfToken()
                },
                body: JSON.stringify({
                    challenge_ids: Array.from(state.selectedChallenges),
                    updates: updates
                })
            });
            
            const data = await response.json();
            
            if (data.success) {
                // Refresh challenges to show updated data
                await fetchChallenges();
                
                // Clear bulk edit form
                clearBulkEditForm();
                
                // Show success notification
                showNotification(data.message || 'Challenges updated successfully', 'success');
            } else {
                showNotification(data.message || 'Error updating challenges', 'danger');
            }
        } catch (error) {
            showNotification(`Error applying bulk updates: ${error.message}`, 'danger');
        }
    }
    
    /**
     * Shows a loading indicator in the table
     */
    function showLoadingIndicator() {
        elements.challengesTbody.innerHTML = `
            <tr>
                <td colspan="9" class="text-center py-4">
                    <div class="spinner-border text-primary" role="status">
                        <span class="sr-only">Loading...</span>
                    </div>
                </td>
            </tr>
        `;
    }
    
    /**
     * Shows an error in the table
     */
    function showError(message) {
        elements.challengesTbody.innerHTML = `
            <tr>
                <td colspan="9" class="text-center py-4">
                    <div class="alert alert-danger mb-0">
                        <i class="fas fa-exclamation-circle mr-2"></i>
                        ${escapeHtml(message)}
                    </div>
                </td>
            </tr>
        `;
    }
    
    /**
     * Shows a notification
     */
    function showNotification(message, type = 'info') {
        // Create notification element if it doesn't exist
        let notificationContainer = document.getElementById('notification-container');
        if (!notificationContainer) {
            notificationContainer = document.createElement('div');
            notificationContainer.id = 'notification-container';
            notificationContainer.style.position = 'fixed';
            notificationContainer.style.top = '20px';
            notificationContainer.style.right = '20px';
            notificationContainer.style.zIndex = '9999';
            document.body.appendChild(notificationContainer);
        }
        
        // Create notification
        const notification = document.createElement('div');
        notification.className = `alert alert-${type} shadow-sm`;
        notification.innerHTML = message;
        notification.style.marginBottom = '10px';
        
        // Add to container
        notificationContainer.appendChild(notification);
        
        // Remove after timeout
        setTimeout(() => {
            notification.style.opacity = '0';
            notification.style.transition = 'opacity 0.5s ease';
            setTimeout(() => {
                notification.remove();
                // Remove container if empty
                if (notificationContainer.children.length === 0) {
                    notificationContainer.remove();
                }
            }, 500);
        }, 3000);
    }
    
    /**
     * Fetches flag types from the server
     */
    async function fetchFlagTypes() {
        try {
            const response = await fetch('/plugins/bulk-challenge-manager/api/flag-types');
            const data = await response.json();
            
            if (data.success && data.types && data.types.length > 0) {
                state.flagTypes = data.types;
            }
        } catch (error) {
            console.error('Error fetching flag types:', error);
        }
    }
    
    /**
     * Loads challenges with current filters
     */
    async function loadChallenges() {
        await fetchChallenges();
    }
    
    /**
     * Helper to get CSRF token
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
        console.warn('CSRF token not found. Requests may fail.');
        return '';
    }
    
    /**
     * Helper to escape HTML
     */
    function escapeHtml(text) {
        if (!text) return '';
        const map = {
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#039;'
        };
        return text.toString().replace(/[&<>"']/g, m => map[m]);
    }
    
    /**
     * Creates a debounced function
     */
    function debounce(func, wait) {
        let timeout;
        return function(...args) {
            clearTimeout(timeout);
            timeout = setTimeout(() => func.apply(this, args), wait);
        };
    }
    
    // ===== Initialize =====
    
    // Fetch flag types
    fetchFlagTypes();
    
    // Initial load of challenges
    loadChallenges();
    
    // Load and update server time
    updateServerTime();
    
    // Update server time every 30 seconds
    setInterval(updateServerTime, 30000);

// Add this to bulk_manager.js INSIDE the main DOMContentLoaded function, 
// just before the closing }); at the end of the file

// ===== Challenge & Category Ordering Feature =====

    // Additional DOM elements for ordering
    const orderingElements = {
        categoryOrderList: document.getElementById('category-order-list'),
        challengeOrderList: document.getElementById('challenge-order-list'),
        orderingCategorySelect: document.getElementById('ordering-category-select'),
        saveOrderingBtn: document.getElementById('save-ordering-btn'),
        functionPreview: document.getElementById('function-preview'),
        generatedFunctions: document.getElementById('generated-functions')
    };
    
    // State for ordering
    const orderingState = {
        categoryOrder: [],
        challengeOrderByCategory: {},
        sortableLists: {},
        currentSettings: null
    };
    
    // Load Sortable.js dynamically
    function loadSortableJS() {
        return new Promise((resolve, reject) => {
            if (typeof Sortable !== 'undefined') {
                resolve();
                return;
            }
            
            const script = document.createElement('script');
            script.src = 'https://cdn.jsdelivr.net/npm/sortablejs@1.15.0/Sortable.min.js';
            script.onload = resolve;
            script.onerror = reject;
            document.head.appendChild(script);
        });
    }
    
    // Initialize ordering feature
    async function initializeOrdering() {
        try {
            await loadSortableJS();
            await loadCurrentSettings();
            await loadCategoriesForOrdering();
            setupOrderingEventListeners();
        } catch (error) {
            console.error('Error initializing ordering feature:', error);
            showNotification('Error loading ordering feature', 'danger');
        }
    }
    
    // Load current theme settings
    async function loadCurrentSettings() {
        try {
            const response = await fetch('/api/v1/configs/theme_settings');
            const data = await response.json();
            
            if (data.success && data.data) {
                // The API returns the config object with id, key, value
                // We need to parse the 'value' field which contains our JSON settings
                let settingsValue = data.data;
                if (typeof settingsValue === 'object' && settingsValue.value) {
                    settingsValue = settingsValue.value;
                }
                
                // Now parse the JSON string to get the actual settings
                try {
                    orderingState.currentSettings = typeof settingsValue === 'string' 
                        ? JSON.parse(settingsValue) 
                        : settingsValue;
                } catch (e) {
                    console.error('Error parsing theme settings:', e);
                    orderingState.currentSettings = getDefaultSettings();
                }
                
                // Ensure we have the correct structure
                if (!orderingState.currentSettings.hasOwnProperty('challenge_window_size')) {
                    orderingState.currentSettings = getDefaultSettings();
                }
                
                // If there's an existing challenge_order function, try to parse it to restore state
                if (orderingState.currentSettings.challenge_order) {
                    try {
                        // Extract the orderMap from the function string
                        const match = orderingState.currentSettings.challenge_order.match(/const orderMap = ({[^}]+})/);
                        if (match) {
                            const orderMap = JSON.parse(match[1]);
                            // Reconstruct challengeOrderByCategory from the orderMap
                            // Group challenges by their category and order
                            for (const [challengeId, order] of Object.entries(orderMap)) {
                                const challenge = state.challenges.find(c => c.id == challengeId);
                                if (challenge) {
                                    const category = challenge.category || 'Uncategorized';
                                    if (!orderingState.challengeOrderByCategory[category]) {
                                        orderingState.challengeOrderByCategory[category] = [];
                                    }
                                    orderingState.challengeOrderByCategory[category][order] = challenge.name;
                                }
                            }
                            // Remove any undefined entries and compact arrays
                            for (const category in orderingState.challengeOrderByCategory) {
                                orderingState.challengeOrderByCategory[category] = 
                                    orderingState.challengeOrderByCategory[category].filter(Boolean);
                            }
                        }
                    } catch (e) {
                        console.error('Error parsing existing challenge order:', e);
                    }
                }
            } else {
                orderingState.currentSettings = getDefaultSettings();
            }
        } catch (error) {
            console.error('Error loading theme settings:', error);
            orderingState.currentSettings = getDefaultSettings();
        }
    }
    
    // Helper function for default settings
    function getDefaultSettings() {
        return {
            challenge_window_size: "norm",
            challenge_category_order: "",
            challenge_order: "",
            use_builtin_code_highlighter: true
        };
    }
    
    // Load categories for ordering
    async function loadCategoriesForOrdering() {
        try {
            // Get unique categories from challenges
            const categories = [...new Set(state.challenges.map(c => c.category || 'Uncategorized'))];
            
            // Sort categories if there's an existing order function
            if (orderingState.currentSettings.challenge_category_order) {
                try {
                    const orderFn = new Function(`return (${orderingState.currentSettings.challenge_category_order})`);
                    categories.sort(orderFn());
                } catch (e) {
                    console.error('Error applying existing category order:', e);
                }
            }
            
            orderingState.categoryOrder = categories;
            renderCategoryOrderList();
            updateCategorySelector();
        } catch (error) {
            console.error('Error loading categories:', error);
        }
    }
    
    // Render category order list
    function renderCategoryOrderList() {
        if (!orderingElements.categoryOrderList) return;
        
        orderingElements.categoryOrderList.innerHTML = '';
        
        orderingState.categoryOrder.forEach(category => {
            const categoryItem = createSortableItem(category, 'category');
            orderingElements.categoryOrderList.appendChild(categoryItem);
        });
        
        // Initialize Sortable for categories
        if (orderingState.sortableLists.categories) {
            orderingState.sortableLists.categories.destroy();
        }
        
        orderingState.sortableLists.categories = new Sortable(orderingElements.categoryOrderList, {
            animation: 150,
            ghostClass: 'sortable-ghost',
            chosenClass: 'sortable-chosen',
            dragClass: 'sortable-drag',
            handle: '.drag-handle',
            onEnd: function(evt) {
                // Update category order array
                const newOrder = [];
                orderingElements.categoryOrderList.querySelectorAll('.sortable-item').forEach(item => {
                    newOrder.push(item.dataset.value);
                });
                orderingState.categoryOrder = newOrder;
                
                // Update preview
                updateFunctionPreview();
            }
        });
    }
    
    // Update category selector
    function updateCategorySelector() {
        if (!orderingElements.orderingCategorySelect) return;
        
        // Clear existing options except the first
        while (orderingElements.orderingCategorySelect.options.length > 1) {
            orderingElements.orderingCategorySelect.remove(1);
        }
        
        // Add categories
        orderingState.categoryOrder.forEach(category => {
            const option = document.createElement('option');
            option.value = category;
            option.textContent = category;
            orderingElements.orderingCategorySelect.appendChild(option);
        });
    }
    
    // Create sortable item element
    function createSortableItem(name, type = 'challenge') {
        const item = document.createElement('div');
        item.className = `sortable-item ${type}-item`;
        item.dataset.value = name;
        
        if (type === 'category') {
            const challengeCount = state.challenges.filter(c => 
                (c.category || 'Uncategorized') === name
            ).length;
            
            item.innerHTML = `
                <i class="fas fa-grip-vertical drag-handle"></i>
                <span class="item-name">${escapeHtml(name)}</span>
                <span class="badge badge-secondary item-badge">${challengeCount} challenges</span>
            `;
        } else {
            // For challenges, find the challenge object
            const challenge = state.challenges.find(c => c.name === name);
            if (challenge) {
                item.innerHTML = `
                    <i class="fas fa-grip-vertical drag-handle"></i>
                    <span class="item-name">${escapeHtml(name)}</span>
                    <span class="badge badge-primary item-badge">${challenge.value} pts</span>
                `;
            }
        }
        
        return item;
    }
    
    // Load challenges for a specific category
    function loadChallengesForCategory(category) {
        if (!orderingElements.challengeOrderList) return;
        
        orderingElements.challengeOrderList.innerHTML = '';
        
        // Get challenges for this category
        const challenges = state.challenges.filter(c => 
            (c.category || 'Uncategorized') === category
        );
        
        // Sort by existing order if available
        if (orderingState.challengeOrderByCategory[category]) {
            challenges.sort((a, b) => {
                const orderA = orderingState.challengeOrderByCategory[category].indexOf(a.name);
                const orderB = orderingState.challengeOrderByCategory[category].indexOf(b.name);
                if (orderA === -1) return 1;
                if (orderB === -1) return -1;
                return orderA - orderB;
            });
        } else {
            // If no order defined yet, initialize it with current challenge names
            orderingState.challengeOrderByCategory[category] = challenges.map(c => c.name);
        }
        
        // Render challenges
        challenges.forEach(challenge => {
            const challengeItem = createSortableItem(challenge.name, 'challenge');
            orderingElements.challengeOrderList.appendChild(challengeItem);
        });
        
        // Initialize Sortable for challenges
        if (orderingState.sortableLists.challenges) {
            orderingState.sortableLists.challenges.destroy();
        }
        
        orderingState.sortableLists.challenges = new Sortable(orderingElements.challengeOrderList, {
            animation: 150,
            ghostClass: 'sortable-ghost',
            chosenClass: 'sortable-chosen',
            dragClass: 'sortable-drag',
            handle: '.drag-handle',
            onEnd: function(evt) {
                // Update challenge order for this category
                const newOrder = [];
                orderingElements.challengeOrderList.querySelectorAll('.sortable-item').forEach(item => {
                    newOrder.push(item.dataset.value);
                });
                orderingState.challengeOrderByCategory[category] = newOrder;
                
                // Update preview
                updateFunctionPreview();
            }
        });
    }
    
    // Generate category order function
    function generateCategoryOrderFunction() {
        if (orderingState.categoryOrder.length === 0) return "";
        
        // Create a simple comparison function based on the order array
        const orderArray = JSON.stringify(orderingState.categoryOrder);
        return `(a, b) => {
            const order = ${orderArray};
            const indexA = order.indexOf(a);
            const indexB = order.indexOf(b);
            if (indexA === -1 && indexB === -1) return 0;
            if (indexA === -1) return 1;
            if (indexB === -1) return -1;
            return indexA - indexB;
        }`.replace(/\n\s*/g, ' ').trim();
    }
    
    // Generate challenge order function
    function generateChallengeOrderFunction() {
        if (Object.keys(orderingState.challengeOrderByCategory).length === 0) return "";
        
        // Create a map of challenge IDs to their order position
        const orderMap = {};
        let globalOrder = 0;
        
        // For each category, map challenge names to IDs and assign order
        for (const [category, challengeNames] of Object.entries(orderingState.challengeOrderByCategory)) {
            challengeNames.forEach((name) => {
                // Find the challenge by name to get its ID
                const challenge = state.challenges.find(c => c.name === name);
                if (challenge) {
                    // Store ID as number (not string) with its order
                    orderMap[challenge.id] = globalOrder++;
                }
            });
        }
        
        const orderMapStr = JSON.stringify(orderMap);
        
        // Generate a simple comparison function without comments
        return `(a, b) => {
            const orderMap = ${orderMapStr};
            const orderA = orderMap[a.id];
            const orderB = orderMap[b.id];
            if (orderA !== undefined && orderB !== undefined) return orderA - orderB;
            if (orderA !== undefined) return -1;
            if (orderB !== undefined) return 1;
            return a.value - b.value;
        }`.replace(/\s+/g, ' ').trim();
    }
    
    // Update function preview (for debugging)
    function updateFunctionPreview() {
        if (!orderingElements.generatedFunctions) return;
        
        const categoryFn = generateCategoryOrderFunction();
        const challengeFn = generateChallengeOrderFunction();
        
        orderingElements.generatedFunctions.textContent = 
            `challenge_category_order:\n${categoryFn || '// No custom order defined'}\n\n` +
            `challenge_order:\n${challengeFn || '// No custom order defined'}`;
        
        // Show preview if hidden
        if (orderingElements.functionPreview && orderingElements.functionPreview.classList.contains('d-none')) {
            // Uncomment to show debug preview
            // orderingElements.functionPreview.classList.remove('d-none');
        }
    }
    
    // Save ordering to CTFd config
    async function saveOrdering() {
        try {
            // Generate functions
            const categoryOrderFn = generateCategoryOrderFunction();
            const challengeOrderFn = generateChallengeOrderFunction();
            
            // Create clean settings object with only the required fields
            const newSettings = {
                challenge_window_size: orderingState.currentSettings.challenge_window_size || "norm",
                challenge_category_order: categoryOrderFn,
                challenge_order: challengeOrderFn,
                use_builtin_code_highlighter: orderingState.currentSettings.use_builtin_code_highlighter !== false
            };
            
            // Save to CTFd config - send just the JSON string as value
            const response = await fetch('/api/v1/configs', {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                    'CSRF-Token': getCsrfToken()
                },
                body: JSON.stringify({
                    'theme_settings': JSON.stringify(newSettings)
                })
            });
            
            const data = await response.json();
            
            if (data.success) {
                orderingState.currentSettings = newSettings;
                showNotification('Challenge ordering saved successfully! Players will see challenges in the new order.', 'success');
            } else {
                throw new Error(data.message || 'Failed to save settings');
            }
        } catch (error) {
            console.error('Error saving ordering:', error);
            showNotification(`Error saving ordering: ${error.message}`, 'danger');
        }
    }
    
    // Setup event listeners for ordering
    function setupOrderingEventListeners() {
        // Category selector change
        if (orderingElements.orderingCategorySelect) {
            orderingElements.orderingCategorySelect.addEventListener('change', function() {
                const category = this.value;
                if (category) {
                    loadChallengesForCategory(category);
                } else {
                    orderingElements.challengeOrderList.innerHTML = `
                        <div class="text-muted text-center py-4">
                            <i>Select a category to view and reorder its challenges</i>
                        </div>
                    `;
                }
            });
        }
        
        // Save button
        if (orderingElements.saveOrderingBtn) {
            orderingElements.saveOrderingBtn.addEventListener('click', saveOrdering);
        }
    }
    
    // Hook into the main challenges load to refresh ordering
    const originalFetchChallenges = fetchChallenges;
    window.fetchChallenges = fetchChallenges = async function() {
        await originalFetchChallenges.call(this);
        await loadCategoriesForOrdering();
    };
    
    // Initialize ordering feature
    initializeOrdering();
    
    /**
     * Updates bonus display in challenge row
     */
    function updateBonusInRow(row, bonus) {
        if (!row) return;
        const bonusCell = row.querySelector('td:nth-child(8)');
        if (bonusCell) {
            bonusCell.innerHTML = BonusManager.formatBonusDisplay(bonus);
        }
    }
    
    /**
     * Sets up bonus fields in challenge edit form
     */
    function setupChallengeEditBonus(form, challenge) {
        const bonus = challenge.bonus || {
            enabled: true,
            bonus_type: 'percentage',
            bonus_value: 0,
            bonus_solves: 3,
            bonus_decrement: 0
        };
        
        // Set checkbox
        const enabledCheckbox = form.querySelector('.challenge-bonus-enabled');
        if (enabledCheckbox) {
            enabledCheckbox.checked = bonus.enabled;
        }
        
        // Set type
        const typeSelect = form.querySelector('.challenge-bonus-type');
        if (typeSelect) {
            typeSelect.value = bonus.bonus_type || 'percentage';
        }
        
        // Set value
        const valueInput = form.querySelector('.challenge-bonus-value');
        if (valueInput) {
            valueInput.value = bonus.bonus_value || 0;
        }
        
        // Set solves
        const solvesInput = form.querySelector('.challenge-bonus-solves');
        if (solvesInput) {
            solvesInput.value = bonus.bonus_solves || 3;
        }
        
        // Set decrement
        const decrementInput = form.querySelector('.challenge-bonus-decrement');
        if (decrementInput) {
            decrementInput.value = bonus.bonus_decrement || 0;
        }
        
        // Setup event handlers
        BonusManager.setupChallengeEditBonus(form);
    }
});

