// public/js/new-request.js
(function () {
  // Wait for DOM to be ready
  document.addEventListener('DOMContentLoaded', function() {
    try {
      initializePickupForm();
    } catch (error) {
      console.error('Error initializing pickup form:', error);
    }
  });

  function initializePickupForm() {
    const pickupsEl = document.getElementById("pickups");
    const addBtn = document.getElementById("addPickup");

    if (!pickupsEl || !addBtn) {
      console.error('Required elements not found');
      return;
    }

  const MAX_PICKUPS = 10;
  const MAX_FILE_BYTES = 3 * 1024 * 1024; // 3 MB
  let ix = 0;

  function htmlToEl(html) {
    const t = document.createElement("template");
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }

  function buildTimeOptions() {
    const opts = [];
    for (let h = 0; h < 24; h++) {
      for (let m = 0; m < 60; m += 30) {
        const hh = String(h).padStart(2, "0");
        const mm = String(m).padStart(2, "0");
        const label = fmtAMPM(h, m);
        const isDefault = h === 17 && m === 0; // 5:00 PM
        opts.push(`<option value="${hh}:${mm}" ${isDefault ? 'selected' : ''}>${label}</option>`);
      }
    }
    return opts.join("");
  }

  function fmtAMPM(h, m) {
    const ampm = h < 12 ? "AM" : "PM";
    let hh = h % 12;
    if (hh === 0) hh = 12;
    const mm = String(m).padStart(2, "0");
    return `${hh}:${mm}${ampm}`;
  }

  function addPickup() {
    const count = pickupsEl.querySelectorAll(".pickup-row").length;
    if (count >= MAX_PICKUPS) {
      alert("You can add up to 10 pickups.");
      return;
    }

    const row = htmlToEl(`
      <div class="pickup-row">
        <h4>Pickup ${count + 1}</h4>
        
        <div class="pickup-details">
          <label>Date
            <input type="date" name="pickup_date" value="${new Date().toISOString().split('T')[0]}" required />
          </label>
          <label>Latest Pickup Time
            <select name="pickup_close_time">
              ${buildTimeOptions()}
            </select>
          </label>
        </div>

        <div class="address-section">
          <label>Address
            <textarea name="pickup_address" required placeholder="Enter pickup address" data-address-input></textarea>
            <div class="address-suggestions" style="display:none; position:absolute; background:white; border:1px solid #ccc; max-height:200px; overflow-y:auto; z-index:1000; width:100%; box-shadow:0 2px 5px rgba(0,0,0,0.2);"></div>
          </label>
        </div>

        <div class="address-fields">
          <label>Street Number
            <input type="text" name="pickup_street_number" placeholder="e.g., 123" />
          </label>
          <label>Street Name
            <input type="text" name="pickup_street_name" placeholder="e.g., Main Street" />
          </label>
          <label>Unit Number (Optional)
            <input type="text" name="pickup_unit" placeholder="e.g., Unit 5A" />
          </label>
          <label>Postal Code
            <input type="text" name="pickup_postal_code" placeholder="e.g., L4X 2C6" pattern="[A-Za-z][0-9][A-Za-z] [0-9][A-Za-z][0-9]" title="Format: A1A 1A1" />
          </label>
          <label>Name
            <input type="text" name="pickup_name" placeholder="Pickup contact name" />
          </label>
        </div>

        <div class="attachments-section">
          <label>Attachments
            <div class="attachments-container" id="attachments_${ix}">
              <div class="file-drop-zone" data-file-input="pickup_attachment_${ix}_0">
                <input type="file" name="pickup_attachment_${ix}[]" accept="image/*" multiple style="display:none;" />
                <div class="drop-zone-content">
                  <div class="drop-zone-icon">📎</div>
                  <div class="drop-zone-text">
                    <p>Drop files here or <span class="click-to-browse">click to browse</span></p>
                    <p class="file-info">Images only, max 3MB each</p>
                  </div>
                  <div class="attachment-actions" style="margin-top:8px;">
                    <button type="button" class="button secondary" style="font-size:0.8rem; padding:4px 8px; margin-right:4px;" data-camera>📷 Camera</button>
                    <button type="button" class="button secondary" style="font-size:0.8rem; padding:4px 8px;" data-browse>📁 Browse</button>
                  </div>
                </div>
                <div class="attachment-preview" style="display:none; margin-top:8px;">
                  <div class="file-list"></div>
                </div>
              </div>
            </div>
            <button type="button" class="button secondary add-attachment-btn" data-pickup="${ix}">➕ Add Another Attachment</button>
          </label>
        </div>

        <div class="additional-info">
          <label>PO Number (Optional)
            <input type="text" name="pickup_po_number" placeholder="Purchase Order Number" />
          </label>
          <label>Delivery Name (Optional)
            <input type="text" name="pickup_delivery_name" placeholder="Delivery Contact Name" />
          </label>
        </div>

        <label>Note (Optional)
          <textarea name="pickup_note" placeholder="Notes for this pickup"></textarea>
        </label>

        <div class="pickup-actions">
          <button type="button" class="button danger" data-remove>🗑️ Remove Pickup</button>
        </div>
      </div>
    `);

    // Set up file handling for the first attachment
    setupFileHandling(row, ix, 0);

    // Add attachment button
    const addAttachmentBtn = row.querySelector('.add-attachment-btn');
    addAttachmentBtn.addEventListener('click', () => {
      addAttachment(row, ix);
    });

    // Remove button
    row.querySelector("[data-remove]").addEventListener("click", () => row.remove());
    
    pickupsEl.appendChild(row);
    ix++;
  }

  function addAttachment(pickupRow, pickupIndex) {
    const attachmentsContainer = pickupRow.querySelector('.attachments-container');
    const attachmentCount = attachmentsContainer.querySelectorAll('.file-drop-zone').length;
    
    if (attachmentCount >= 5) {
      alert('Maximum 5 attachments per pickup');
      return;
    }

    const attachmentDiv = htmlToEl(`
      <div class="file-drop-zone" data-file-input="pickup_attachment_${pickupIndex}_${attachmentCount}">
        <input type="file" name="pickup_attachment_${pickupIndex}[]" accept="image/*" multiple style="display:none;" />
        <div class="drop-zone-content">
          <div class="drop-zone-icon">📎</div>
          <div class="drop-zone-text">
            <p>Drop files here or <span class="click-to-browse">click to browse</span></p>
            <p class="file-info">Images only, max 3MB each</p>
          </div>
          <div class="attachment-actions" style="margin-top:8px;">
            <button type="button" class="button secondary" style="font-size:0.8rem; padding:4px 8px; margin-right:4px;" data-camera>📷 Camera</button>
            <button type="button" class="button secondary" style="font-size:0.8rem; padding:4px 8px;" data-browse>📁 Browse</button>
          </div>
        </div>
        <div class="attachment-preview" style="display:none; margin-top:8px;">
          <div class="file-list"></div>
        </div>
      </div>
    `);

    setupFileHandling(attachmentDiv, pickupIndex, attachmentCount);
    attachmentsContainer.appendChild(attachmentDiv);
  }

  function setupFileHandling(container, pickupIndex, attachmentIndex) {
    const fileInput = container.querySelector(`input[type="file"]`);
    const dropZone = container.querySelector('.file-drop-zone');
    const previewDiv = container.querySelector('.attachment-preview');
    const fileList = container.querySelector('.file-list');
    const cameraBtn = container.querySelector('[data-camera]');
    const browseBtn = container.querySelector('[data-browse]');
    
    // Store files in a data attribute to maintain them across selections
    let selectedFiles = [];

    function validateFile(file) {
      if (!file.type.startsWith("image/")) {
        alert("Only image files are allowed.");
        return false;
      }
      if (file.size > MAX_FILE_BYTES) {
        alert("File too large. Max 3 MB.");
        return false;
      }
      return true;
    }

    function addFileToList(file) {
      if (!validateFile(file)) return false;
      
      // Check if file already exists
      const exists = selectedFiles.some(f => f.name === file.name && f.size === file.size);
      if (exists) {
        alert("This file is already selected.");
        return false;
      }
      
      selectedFiles.push(file);
      updateFileList();
      return true;
    }

    function removeFileFromList(fileName) {
      selectedFiles = selectedFiles.filter(f => f.name !== fileName);
      updateFileList();
    }

    function updateFileList() {
      if (selectedFiles.length === 0) {
        previewDiv.style.display = 'none';
        dropZone.classList.remove('has-file');
        return;
      }

      previewDiv.style.display = 'block';
      dropZone.classList.add('has-file');
      
      fileList.innerHTML = '';
      selectedFiles.forEach((file, index) => {
        const fileItem = document.createElement('div');
        fileItem.className = 'file-item';
        fileItem.style.cssText = 'display:flex; align-items:center; justify-content:space-between; padding:8px; margin:4px 0; background:#f8f9fa; border-radius:4px; border:1px solid #dee2e6;';
        
        const fileInfo = document.createElement('div');
        fileInfo.style.cssText = 'display:flex; align-items:center; flex:1;';
        
        const fileIcon = document.createElement('span');
        fileIcon.textContent = '📷';
        fileIcon.style.cssText = 'margin-right:8px;';
        
        const fileName = document.createElement('span');
        fileName.textContent = file.name;
        fileName.style.cssText = 'font-size:0.9rem; color:#495057;';
        
        const fileSize = document.createElement('span');
        fileSize.textContent = `(${(file.size / 1024 / 1024).toFixed(1)}MB)`;
        fileSize.style.cssText = 'font-size:0.8rem; color:#6c757d; margin-left:8px;';
        
        fileInfo.appendChild(fileIcon);
        fileInfo.appendChild(fileName);
        fileInfo.appendChild(fileSize);
        
        const actions = document.createElement('div');
        actions.style.cssText = 'display:flex; gap:4px;';
        
        const previewBtn = document.createElement('button');
        previewBtn.type = 'button';
        previewBtn.className = 'button secondary';
        previewBtn.style.cssText = 'font-size:0.7rem; padding:2px 6px;';
        previewBtn.textContent = '👁️';
        previewBtn.title = 'Preview';
        previewBtn.addEventListener('click', () => {
          const reader = new FileReader();
          reader.onload = (e) => {
            const newWindow = window.open();
            newWindow.document.write(`<img src="${e.target.result}" style="max-width:100%; height:auto;" />`);
          };
          reader.readAsDataURL(file);
        });
        
        const deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'button danger';
        deleteBtn.style.cssText = 'font-size:0.7rem; padding:2px 6px;';
        deleteBtn.textContent = '🗑️';
        deleteBtn.title = 'Delete';
        deleteBtn.addEventListener('click', () => {
          removeFileFromList(file.name);
        });
        
        actions.appendChild(previewBtn);
        actions.appendChild(deleteBtn);
        
        fileItem.appendChild(fileInfo);
        fileItem.appendChild(actions);
        fileList.appendChild(fileItem);
      });
      
      // Update the file input with all selected files
      const dataTransfer = new DataTransfer();
      selectedFiles.forEach(file => dataTransfer.items.add(file));
      fileInput.files = dataTransfer.files;
    }

    // Camera button
    if (cameraBtn) {
      cameraBtn.addEventListener('click', () => {
        // Create a temporary file input for camera
        const cameraInput = document.createElement('input');
        cameraInput.type = 'file';
        cameraInput.accept = 'image/*';
        cameraInput.capture = 'environment'; // Use back camera on mobile
        
        cameraInput.addEventListener('change', (e) => {
          const files = Array.from(e.target.files);
          files.forEach(file => addFileToList(file));
        });
        
        cameraInput.click();
      });
    }

    // Browse button
    if (browseBtn) {
      browseBtn.addEventListener('click', () => {
        fileInput.click();
      });
    }

    // File input change
    fileInput.addEventListener("change", () => {
      const files = Array.from(fileInput.files);
      files.forEach(file => addFileToList(file));
    });

    // Click to browse (on drop zone)
    dropZone.addEventListener('click', (e) => {
      if (e.target === dropZone || e.target.closest('.drop-zone-text')) {
        fileInput.click();
      }
    });

    // Drag and drop functionality
    dropZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropZone.classList.add('dragover');
    });

    dropZone.addEventListener('dragleave', (e) => {
      e.preventDefault();
      dropZone.classList.remove('dragover');
    });

    dropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropZone.classList.remove('dragover');
      
      const files = Array.from(e.dataTransfer.files);
      files.forEach(file => addFileToList(file));
    });
  }

    // Start with ONE pickup row
    addPickup();

    // Add button always adds another (respecting 10 max)
    addBtn.addEventListener("click", addPickup);
  }
})();