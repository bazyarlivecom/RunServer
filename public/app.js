// Global variables
const servicesContainer = document.getElementById('servicesContainer');
const logsContainer = document.getElementById('logsContainer');
const logServiceSelect = document.getElementById('logServiceSelect');

// Switch tab
function switchTab(tabName, btnEl) {
    document.querySelectorAll('.tab-content').forEach(tab => tab.classList.remove('active'));
    document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));

    const selectedTab = document.getElementById(tabName + '-tab');
    if (selectedTab) {
        selectedTab.classList.add('active');
    }

    const activeBtn = btnEl || document.querySelector(`.tab-btn[data-tab="${tabName}"]`);
    if (activeBtn) {
        activeBtn.classList.add('active');
    }
}

// Load settings
async function loadSettings() {
    try {
        const response = await fetch('/api/config');
        const config = await response.json();
        
        document.getElementById('serverAddress').value = config.serverAddress || '';
        document.getElementById('username').value = config.username || 'frappe';
        document.getElementById('sshKeyPath').value = config.sshKeyPath || '';

        // Check SSH status
        checkSSHStatus();
    } catch (error) {
        console.error('Error loading settings:', error);
    }
}

// Check SSH status and show alert if not available
async function checkSSHStatus() {
    try {
        const response = await fetch('/api/ssh-status');
        const data = await response.json();
        
        const sshAlert = document.getElementById('sshAlert');
        const sshGuideContent = document.getElementById('sshGuideContent');
        
        if (!data.available) {
            sshAlert.style.display = 'block';
            sshGuideContent.textContent = data.guide;
        } else {
            sshAlert.style.display = 'none';
        }
    } catch (error) {
        console.error('Error checking SSH status:', error);
    }
}

// ذخیره‌سازی تنظیمات
async function saveSettings() {
    const serverAddress = document.getElementById('serverAddress').value.trim();
    const username = document.getElementById('username').value.trim();
    const sshKeyPath = document.getElementById('sshKeyPath').value.trim();
    const statusDiv = document.getElementById('settingsStatus');

    if (!serverAddress) {
        showStatus(statusDiv, 'Error: Server address is required', 'error');
        return;
    }

    if (!username) {
        showStatus(statusDiv, 'Error: Username is required', 'error');
        return;
    }

    try {
        const response = await fetch('/api/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ serverAddress, username, sshKeyPath })
        });

        const result = await response.json();
        if (result.success) {
            showStatus(statusDiv, '✅ تنظیمات با موفقیت ذخیره شدند', 'success');
            setTimeout(() => {
                statusDiv.style.display = 'none';
            }, 3000);
        } else {
            showStatus(statusDiv, `❌ خطا: ${result.message}`, 'error');
        }
    } catch (error) {
        console.error('خطا:', error);
        showStatus(statusDiv, '❌ خطای درخواست', 'error');
    }
}

// Display settings status
function showStatus(element, message, type) {
    element.textContent = message;
    element.className = `settings-status ${type}`;
    element.style.display = 'block';
}

// Load services
async function loadServices() {
    try {
        const response = await fetch('/api/services?portStatus=1');
        const services = await response.json();
        renderServices(services);
        populateLogDropdown(services);
        updateDashboardStats(services);
    } catch (error) {
        console.error('Error loading services:', error);
    }
}

function updateDashboardStats(services) {
    const statsEl = document.getElementById('dashboardStats');
    if (!statsEl) return;

    const running = services.filter(s => s.running).length;
    const portsBusy = services.filter(s => s.port && s.portInUse).length;
    const total = services.length;

    statsEl.innerHTML = `
        <div class="stat-pill"><span class="stat-value">${total}</span><span class="stat-label">سرویس</span></div>
        <div class="stat-pill stat-success"><span class="stat-value">${running}</span><span class="stat-label">فعال</span></div>
        <div class="stat-pill stat-warning"><span class="stat-value">${portsBusy}</span><span class="stat-label">پورت اشغال</span></div>
    `;
}

function setButtonLoading(btn, loading) {
    if (!btn) return;
    btn.disabled = loading;
    btn.classList.toggle('is-loading', loading);
}

// Render service cards
function renderServices(services) {
    if (!services.length) {
        servicesContainer.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">◇</div>
                <h3>هنوز سرویسی تعریف نشده</h3>
                <p>از فرم پایین صفحه اولین سرویس خود را اضافه کنید.</p>
            </div>
        `;
        return;
    }

    servicesContainer.innerHTML = '';
    services.forEach(service => {
        servicesContainer.appendChild(createServiceCard(service));
    });
}

// Create service card
function createServiceCard(service) {
    const card = document.createElement('div');
    card.className = `service-card ${service.running ? 'running' : 'stopped'}`;
    card.id = `service-${service.id}`;
    
    const statusLabel = service.running ? 'در حال اجرا' : 'متوقف';
    const badgeClass = service.running ? 'running' : 'stopped';
    const startTime = service.startTime ? new Date(service.startTime).toLocaleTimeString('fa-IR') : '—';
    const safeId = escapeHtml(service.id);
    const urlBlock = service.url
        ? `<a class="service-url-card" href="${escapeHtml(service.url)}" target="_blank" rel="noopener noreferrer"><span class="url-icon">↗</span><span>${escapeHtml(service.url)}</span></a>`
        : '<span class="service-url muted">آدرس URL تعریف نشده — پورت را هنگام افزودن سرویس وارد کنید</span>';

    const portBlock = service.port
        ? `<div class="port-status ${service.portInUse ? 'busy' : 'free'}">
            <span class="port-chip">:${service.port}</span>
            <span class="port-state">${service.portInUse ? 'اشغال' : 'آزاد'}</span>
           </div>`
        : '<span class="port-chip port-chip-muted">بدون پورت</span>';

    card.innerHTML = `
        <div class="service-card-top">
            <div class="service-header">
                <div class="service-status-indicator ${badgeClass}"></div>
                <h3 class="service-title">${escapeHtml(service.name)}</h3>
            </div>
            <span class="status-badge ${badgeClass}">${statusLabel}</span>
        </div>

        <div class="service-url-wrap">
            ${urlBlock}
        </div>

        <div class="service-port-bar">
            ${portBlock}
            <button type="button" class="btn btn-free-port" onclick="handleFreePort('${safeId}', this)" ${!service.port ? 'disabled' : ''} title="آزاد کردن پورت روی سرور">
                آزادسازی پورت
            </button>
        </div>

        <div class="service-meta">
            <span class="meta-icon">◷</span>
            <span>شروع: ${startTime}</span>
        </div>
        
        <div class="service-actions">
            <button class="btn btn-start" onclick="handleStart('${safeId}')" ${service.running ? 'disabled' : ''}>
                شروع
            </button>
            <button class="btn btn-stop" onclick="handleStop('${safeId}')" ${!service.running ? 'disabled' : ''}>
                توقف
            </button>
            <button class="btn btn-logs" onclick="goToLogs('${safeId}')">
                لاگ
            </button>
            <button class="btn btn-delete" onclick="handleDeleteService('${safeId}')" ${service.running ? 'disabled' : ''} title="حذف سرویس">
                ✕
            </button>
        </div>
    `;
    
    return card;
}

// Populate log dropdown
function populateLogDropdown(services) {
    logServiceSelect.innerHTML = '<option value="">— انتخاب سرویس —</option>';
    services.forEach(service => {
        const option = document.createElement('option');
        option.value = service.id;
        option.textContent = service.name;
        logServiceSelect.appendChild(option);
    });
}

// Go to logs tab
function goToLogs(serviceId) {
    logServiceSelect.value = serviceId;
    updateLogs();
    switchTab('logs', document.querySelector('.tab-btn[data-tab="logs"]'));
}

// Free port
async function handleFreePort(serviceId, btn) {
    setButtonLoading(btn, true);
    try {
        const response = await fetch(`/api/free-port/${serviceId}`, { method: 'POST' });
        const result = await response.json();

        if (result.success) {
            showNotification(result.message, 'success');
        } else {
            showNotification(result.message || 'خطا در آزادسازی پورت', 'error');
        }

        setTimeout(loadServices, 600);
    } catch (error) {
        console.error('خطا:', error);
        showNotification('خطای درخواست', 'error');
    } finally {
        setButtonLoading(btn, false);
    }
}

// Start service
async function handleStart(serviceId) {
    const btn = document.querySelector(`#service-${serviceId} .btn-start`);
    setButtonLoading(btn, true);
    try {
        const response = await fetch(`/api/start/${serviceId}`, { method: 'POST' });
        const result = await response.json();

        if (result.success) {
            showNotification(result.message || 'سرویس شروع شد', 'success');
        } else {
            showNotification(result.message || 'خطا در شروع سرویس', 'error');
        }

        setTimeout(loadServices, 800);
    } catch (error) {
        console.error('خطا:', error);
        showNotification('خطای درخواست', 'error');
    } finally {
        setButtonLoading(btn, false);
    }
}

// Stop service
async function handleStop(serviceId) {
    const btn = document.querySelector(`#service-${serviceId} .btn-stop`);
    setButtonLoading(btn, true);
    try {
        const response = await fetch(`/api/stop/${serviceId}`, { method: 'POST' });
        const result = await response.json();

        if (result.success) {
            showNotification(result.message || 'سرویس متوقف شد', 'success');
        } else {
            showNotification(result.message || 'خطا در توقف', 'error');
        }

        setTimeout(loadServices, 1500);
    } catch (error) {
        console.error('خطا:', error);
        showNotification('خطای درخواست', 'error');
    } finally {
        setButtonLoading(btn, false);
    }
}

// Add service
async function handleAddService() {
    const name = document.getElementById('newServiceName').value.trim();
    const command = document.getElementById('newServiceCommand').value.trim();
    const url = document.getElementById('newServiceUrl').value.trim();
    const port = document.getElementById('newServicePort').value.trim();
    const statusDiv = document.getElementById('addServiceStatus');

    if (!name || !command) {
        showStatus(statusDiv, 'نام و دستور سرویس الزامی است', 'error');
        return;
    }

    try {
        const response = await fetch('/api/services', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name,
                command,
                url: url || undefined,
                port: port ? Number(port) : undefined
            })
        });

        const result = await response.json();
        if (result.success) {
            showStatus(statusDiv, '✅ سرویس با موفقیت اضافه شد', 'success');
            document.getElementById('newServiceName').value = '';
            document.getElementById('newServiceCommand').value = '';
            document.getElementById('newServiceUrl').value = '';
            document.getElementById('newServicePort').value = '';
            loadServices();
        } else {
            showStatus(statusDiv, `❌ ${result.message}`, 'error');
        }
    } catch (error) {
        console.error('خطا:', error);
        showStatus(statusDiv, '❌ خطای درخواست', 'error');
    }
}

// Delete service
async function handleDeleteService(serviceId) {
    if (!confirm('آیا از حذف این سرویس مطمئن هستید؟')) {
        return;
    }

    try {
        const response = await fetch(`/api/services/${serviceId}`, { method: 'DELETE' });
        const result = await response.json();

        if (result.success) {
            showNotification('✅ سرویس حذف شد', 'success');
            loadServices();
        } else {
            showNotification(`❌ ${result.message}`, 'error');
        }
    } catch (error) {
        console.error('خطا:', error);
        showNotification('❌ خطای درخواست', 'error');
    }
}

// Update logs
async function updateLogs() {
    const serviceId = logServiceSelect.value;
    
    if (!serviceId) {
        logsContainer.innerHTML = '<p class="logs-empty">Please select a service</p>';
        return;
    }
    
    try {
        const response = await fetch(`/api/logs/${serviceId}`);
        const logs = await response.json();
        
        if (logs.length === 0) {
            logsContainer.innerHTML = '<p class="logs-empty">No logs available</p>';
            return;
        }
        
        logsContainer.innerHTML = logs.map(log => 
            `<div class="log-entry ${log.type}">${formatLogTime(log.time)} - ${escapeHtml(log.message)}</div>`
        ).join('');
        
        // Scroll to end of logs
        logsContainer.scrollTop = logsContainer.scrollHeight;
    } catch (error) {
        console.error('Error:', error);
        logsContainer.innerHTML = '<p class="logs-empty">Error loading logs</p>';
    }
}

// Format log time
function formatLogTime(time) {
    const date = new Date(time);
    return date.toLocaleTimeString('en-US');
}

// Safe HTML output
function escapeHtml(text) {
    const map = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;'
    };
    return text.replace(/[&<>"']/g, m => map[m]);
}

// Display notification
function showNotification(message, type) {
    const notification = document.createElement('div');
    notification.className = `toast ${type === 'success' ? 'success' : 'error'}`;
    notification.textContent = message;
    document.body.appendChild(notification);

    setTimeout(() => {
        notification.classList.add('toast-out');
        setTimeout(() => notification.remove(), 300);
    }, 3000);
}

// بارگذاری داده‌ها هنگام بارگذاری صفحه
loadServices();
loadSettings();

// به‌روزرسانی خودکار هر 3 ثانیه
setInterval(loadServices, 5000);

// به‌روزرسانی خودکار لاگ‌ها
setInterval(() => {
    if (logServiceSelect.value) {
        updateLogs();
    }
}, 2000);
