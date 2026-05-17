const express = require('express');
const cors = require('cors');
const { spawn, spawnSync, execSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const app = express();
const PORT = 3001;
const CONFIG_FILE = path.join(__dirname, 'config.json');

// Check if SSH is available
function checkSSHAvailable() {
  try {
    execSync('ssh -V', { stdio: 'pipe' });
    return true;
  } catch (error) {
    return false;
  }
}

app.use(cors());
app.use(express.json());
app.use(express.static('public'));

const DEFAULT_SERVICES = {
  api: {
    name: 'API Server',
    command: 'source ~/.nvm/nvm.sh && nvm use 18 && cd ~/ReactAdminPanel/api && node server.js',
    port: 5001,
    url: ''
  },
  front: {
    name: 'Front-End',
    command: 'source ~/.nvm/nvm.sh && nvm use 18 && cd ~/ReactAdminPanel && npm run dev -- --host',
    port: 5173,
    url: ''
  },
  miniWebApp: {
    name: 'Mini Web App',
    command: 'source ~/.nvm/nvm.sh && nvm use 18 && cd ~/ShopMiniWebApp && node server.js',
    port: 3000,
    url: ''
  }
};

// Load configuration
let config = {
  serverAddress: '',
  username: 'frappe',
  sshKeyPath: '',
  services: { ...DEFAULT_SERVICES }
};

function mergeServiceDefaults(savedServices = {}) {
  const merged = { ...savedServices };
  for (const key of Object.keys(DEFAULT_SERVICES)) {
    merged[key] = { ...DEFAULT_SERVICES[key], ...(merged[key] || {}) };
  }
  return merged;
}

// Load saved configuration
function loadConfig() {
  if (fs.existsSync(CONFIG_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
      config = {
        ...config,
        ...data,
        services: mergeServiceDefaults(data.services)
      };
    } catch (error) {
      console.error('Error loading configuration:', error);
    }
  }
}

function slugify(text) {
  const slug = String(text)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  return slug || `service_${Date.now()}`;
}

function getServiceUrl(serviceKey) {
  const svc = config.services[serviceKey];
  if (!svc) return '';
  if (svc.url) return svc.url;
  if (svc.port && config.serverAddress) {
    return `http://${config.serverAddress}:${svc.port}`;
  }
  return '';
}

function buildSshArgs(remoteCommand, interactive = true) {
  const sshArgs = [];
  if (interactive) {
    sshArgs.push('-t');
  }
  sshArgs.push(`${config.username}@${config.serverAddress}`);
  if (config.sshKeyPath) {
    sshArgs.push('-i', config.sshKeyPath);
  }
  sshArgs.push(remoteCommand);
  return sshArgs;
}

function runRemoteCommand(remoteCommand, options = {}) {
  if (!config.serverAddress) return { success: false, message: 'Server not configured' };
  const result = spawnSync('ssh', buildSshArgs(remoteCommand, false), {
    stdio: 'pipe',
    windowsHide: true,
    timeout: options.timeout || 15000,
    encoding: 'utf8'
  });
  return {
    success: result.status === 0,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
    status: result.status
  };
}

function sleepSync(ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    /* wait */
  }
}

function checkRemotePort(port) {
  if (!port || !config.serverAddress) {
    return { inUse: false, pid: null };
  }

  const checkCmd = `lsof -ti:${port} 2>/dev/null | head -1`;
  const result = runRemoteCommand(`bash -lc ${JSON.stringify(checkCmd)}`);
  const pid = (result.stdout || '').trim();
  return { inUse: Boolean(pid), pid: pid || null };
}

function killRemoteService(serviceKey) {
  const svc = config.services[serviceKey];
  if (!svc) return { success: false, message: 'Service not found' };

  const parts = [];
  if (svc.port) {
    parts.push(
      `fuser -k ${svc.port}/tcp 2>/dev/null`,
      `sleep 0.5`,
      `lsof -ti:${svc.port} 2>/dev/null | xargs -r kill -9 2>/dev/null`
    );
  }
  if (svc.killPattern) {
    parts.push(`pkill -f ${JSON.stringify(svc.killPattern)} 2>/dev/null`);
  } else if (svc.command) {
    const nodeMatch = svc.command.match(/cd\s+([^\s&]+)/);
    if (nodeMatch) {
      const dir = nodeMatch[1].replace(/^~/, '$HOME');
      parts.push(`pkill -f "${dir}.*node" 2>/dev/null`);
    }
  }
  parts.push('true');

  const killCmd = `bash -lc ${JSON.stringify(parts.join('; '))}`;
  return runRemoteCommand(killCmd);
}

function freeRemotePort(serviceKey) {
  const svc = config.services[serviceKey];
  if (!svc) {
    return { success: false, message: 'سرویس یافت نشد' };
  }
  if (!config.serverAddress) {
    return { success: false, message: 'ابتدا آدرس سرور را در تنظیمات وارد کنید' };
  }
  if (!svc.port) {
    return { success: false, message: 'پورتی برای این سرویس تعریف نشده است' };
  }

  const port = svc.port;
  const before = checkRemotePort(port);

  if (!before.inUse) {
    return {
      success: true,
      message: `پورت ${port} از قبل آزاد است`,
      port,
      wasInUse: false,
      inUse: false
    };
  }

  addLog(serviceKey, 'info', `پورت ${port} اشغال است (PID: ${before.pid}) — در حال آزادسازی...`);
  killRemoteService(serviceKey);
  sleepSync(1200);

  const after = checkRemotePort(port);
  if (after.inUse) {
    addLog(serviceKey, 'error', `پورت ${port} هنوز اشغال است (PID: ${after.pid})`);
    return {
      success: false,
      message: `پورت ${port} هنوز اشغال است — لاگ را بررسی کنید`,
      port,
      wasInUse: true,
      inUse: true,
      pid: after.pid
    };
  }

  addLog(serviceKey, 'info', `پورت ${port} با موفقیت آزاد شد`);
  return {
    success: true,
    message: `پورت ${port} آزاد شد`,
    port,
    wasInUse: true,
    inUse: false
  };
}

function killLocalProcessTree(proc) {
  if (!proc || !proc.pid) return;
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], {
        stdio: 'pipe',
        windowsHide: true
      });
    } else {
      proc.kill('SIGTERM');
    }
  } catch (error) {
    console.error('Error killing local process:', error);
  }
}

// Save configuration
function saveConfig() {
  try {
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2));
  } catch (error) {
      console.error('Error saving configuration:', error);
  }
}

loadConfig();

// Service state manager
const services = {};

function syncServicesFromConfig() {
  for (const key of Object.keys(config.services)) {
    if (!services[key]) {
      services[key] = {
        name: config.services[key].name,
        process: null,
        running: false,
        logs: [],
        startTime: null,
        stopAttempted: false
      };
    } else {
      services[key].name = config.services[key].name;
    }
  }
  for (const key of Object.keys(services)) {
    if (!config.services[key] && !services[key].running) {
      delete services[key];
    }
  }
}

syncServicesFromConfig();

function wrapRemoteCommand(command) {
  return `bash -lc ${JSON.stringify(
    `trap 'kill -TERM 0 2>/dev/null' EXIT INT TERM; ${command}`
  )}`;
}

// Function to start service
function startService(serviceKey) {
  const service = services[serviceKey];
  if (service.running) {
    return { success: false, message: 'Service is already running' };
  }

  if (!config.serverAddress) {
    return { success: false, message: 'Please configure server address first' };
  }

  // Check if SSH is available
  if (!checkSSHAvailable()) {
    const sshSetupGuide = `
SSH is not installed or not in PATH on your Windows system.

SOLUTION 1: Install OpenSSH for Windows (Recommended)
- Go to: Settings > Apps > Apps & features > Optional features
- Click on "Add an optional feature"
- Search for "OpenSSH Client" and click Install
- Restart your computer or terminal

SOLUTION 2: Use Git Bash (if you have Git installed)
- Install Git Bash from https://gitforwindows.org
- Run this panel from Git Bash terminal

SOLUTION 3: Use Windows Subsystem for Linux (WSL)
- Enable WSL from Windows Features
- Install a Linux distribution from Microsoft Store
- Run the panel from WSL terminal

After installing SSH, please try again.`;
    
    addLog(serviceKey, 'error', 'SSH NOT FOUND - ' + sshSetupGuide);
    return { success: false, message: 'SSH is not installed. See logs for installation guide.' };
  }

  const svcConfig = config.services[serviceKey];
  let portFreed = false;
  if (svcConfig.port) {
    const portStatus = checkRemotePort(svcConfig.port);
    if (portStatus.inUse) {
      addLog(serviceKey, 'info', `پورت ${svcConfig.port} اشغال است — قبل از شروع آزاد می‌شود...`);
    }
    const freeResult = freeRemotePort(serviceKey);
    portFreed = freeResult.wasInUse;
    if (!freeResult.success && freeResult.inUse) {
      return { success: false, message: freeResult.message };
    }
    if (freeResult.wasInUse) {
      addLog(serviceKey, 'info', freeResult.message);
    }
  }

  const command = wrapRemoteCommand(svcConfig.command);
  const sshArgs = buildSshArgs(command, true);
  const sshCmd = `ssh ${sshArgs.map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg)).join(' ')}`;

  try {
    // Run ssh directly — cmd.exe would split on && before ssh sees the remote command
    service.process = spawn('ssh', sshArgs, {
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: true,
      windowsHide: true
    });

    service.running = true;
    service.startTime = new Date();
    service.logs = [];
    service.stopAttempted = false;
    
    addLog(serviceKey, 'info', `Executing command: ${sshCmd}`);

    service.process.stdout.on('data', (data) => {
      const log = data.toString();
      addLog(serviceKey, 'info', log.trim());
    });

    service.process.stderr.on('data', (data) => {
      const log = data.toString();
      addLog(serviceKey, 'error', log.trim());
    });

    service.process.on('close', (code) => {
      service.running = false;
      service.process = null;
      addLog(serviceKey, 'info', `Service exited with code ${code}`);
    });

    const startMsg = portFreed
      ? `سرویس شروع شد (پورت ${svcConfig.port} آزاد شده بود)`
      : 'سرویس با موفقیت شروع شد';
    return { success: true, message: startMsg, portFreed };
  } catch (error) {
    service.running = false;
    return { success: false, message: `خطا: ${error.message}` };
  }
}

// Function to stop service
function stopService(serviceKey) {
  const service = services[serviceKey];
  if (!service.running) {
    return { success: false, message: 'Service is not running' };
  }

  try {
    addLog(serviceKey, 'info', 'Stopping service...');

    const proc = service.process;
    service.stopAttempted = true;

    if (proc) {
      try {
        if (proc.stdin && !proc.stdin.destroyed) {
          proc.stdin.write('\x03');
        }
      } catch (e) {
        /* ignore */
      }

      setTimeout(() => killLocalProcessTree(proc), 500);
    }

    if (config.services[serviceKey]?.port) {
      freeRemotePort(serviceKey);
    } else if (config.services[serviceKey]) {
      killRemoteService(serviceKey);
    }

    service.running = false;
    service.process = null;
    service.startTime = null;
    addLog(serviceKey, 'info', 'Service stopped successfully');

    return { success: true, message: 'Service stopped and port freed' };
  } catch (error) {
    service.running = false;
    service.process = null;
    return { success: false, message: `Error: ${error.message}` };
  }
}

// Helper function to add logs
function addLog(serviceKey, type, message) {
  if (services[serviceKey]) {
    services[serviceKey].logs.push({ type, message, time: new Date() });
    if (services[serviceKey].logs.length > 200) {
      services[serviceKey].logs.shift();
    }
  }
}

// API Routes

// دریافت وضعیت سرویس‌ها
app.get('/api/services', (req, res) => {
  const includePortStatus = req.query.portStatus === '1';

  const servicesStatus = Object.keys(services).map(key => {
    const port = config.services[key]?.port || null;
    const item = {
      id: key,
      name: services[key].name,
      running: services[key].running,
      startTime: services[key].startTime,
      logsCount: services[key].logs.length,
      url: getServiceUrl(key),
      port,
      command: config.services[key]?.command || ''
    };

    if (includePortStatus && port && config.serverAddress) {
      const status = checkRemotePort(port);
      item.portInUse = status.inUse;
      item.portPid = status.pid;
    }

    return item;
  });
  res.json(servicesStatus);
});

// Add service
app.post('/api/services', (req, res) => {
  const { id, name, command, url, port } = req.body;

  if (!name || !command) {
    return res.status(400).json({ success: false, message: 'Name and command are required' });
  }

  const serviceId = id ? slugify(id) : slugify(name);
  if (services[serviceId]) {
    return res.status(409).json({ success: false, message: 'Service ID already exists' });
  }

  config.services[serviceId] = {
    name: name.trim(),
    command: command.trim(),
    url: url ? url.trim() : '',
    port: port ? Number(port) : null
  };

  saveConfig();
  syncServicesFromConfig();

  res.json({
    success: true,
    id: serviceId,
    url: getServiceUrl(serviceId),
    message: 'Service added successfully'
  });
});

// Update service
app.put('/api/services/:service', (req, res) => {
  const { service } = req.params;
  if (!config.services[service]) {
    return res.status(404).json({ success: false, message: 'Service not found' });
  }

  const { name, command, url, port } = req.body;
  if (name) config.services[service].name = name.trim();
  if (command) config.services[service].command = command.trim();
  if (url !== undefined) config.services[service].url = url.trim();
  if (port !== undefined) config.services[service].port = port ? Number(port) : null;

  saveConfig();
  syncServicesFromConfig();

  res.json({
    success: true,
    url: getServiceUrl(service),
    message: 'Service updated successfully'
  });
});

// Delete service
app.delete('/api/services/:service', (req, res) => {
  const { service } = req.params;
  if (!config.services[service]) {
    return res.status(404).json({ success: false, message: 'Service not found' });
  }

  if (services[service]?.running) {
    return res.status(400).json({ success: false, message: 'Stop the service before deleting' });
  }

  delete config.services[service];
  delete services[service];
  saveConfig();

  res.json({ success: true, message: 'Service deleted successfully' });
});

// Get configuration
app.get('/api/config', (req, res) => {
  res.json({
    serverAddress: config.serverAddress,
    username: config.username,
    sshKeyPath: config.sshKeyPath,
    services: config.services,
    sshAvailable: checkSSHAvailable()
  });
});

// Get SSH status
app.get('/api/ssh-status', (req, res) => {
  const available = checkSSHAvailable();
  const guide = `
SOLUTION 1: Install OpenSSH for Windows (Recommended)
- Go to: Settings > Apps > Apps & features > Optional features
- Click on "Add an optional feature"
- Search for "OpenSSH Client" and click Install
- Restart your computer or terminal

SOLUTION 2: Use Git Bash (if you have Git installed)
- Install Git Bash from https://gitforwindows.org
- Run this panel from Git Bash terminal

SOLUTION 3: Use Windows Subsystem for Linux (WSL)
- Enable WSL from Windows Features
- Install a Linux distribution from Microsoft Store
- Run the panel from WSL terminal`;

  res.json({
    available,
    guide: available ? '' : guide
  });
});

// Save configuration
app.post('/api/config', (req, res) => {
  const { serverAddress, username, sshKeyPath } = req.body;

  if (!serverAddress || !username) {
    return res.status(400).json({ success: false, message: 'Server address and username are required' });
  }

  config.serverAddress = serverAddress;
  config.username = username;
  if (sshKeyPath) {
    config.sshKeyPath = sshKeyPath;
  }

  saveConfig();
  res.json({ success: true, message: 'Configuration saved successfully' });
});

// Start service
app.post('/api/start/:service', (req, res) => {
  const { service } = req.params;
  if (!services[service]) {
    return res.status(404).json({ success: false, message: 'Service not found' });
  }
  const result = startService(service);
  res.json(result);
});

// Stop service
app.post('/api/stop/:service', (req, res) => {
  const { service } = req.params;
  if (!services[service]) {
    return res.status(404).json({ success: false, message: 'Service not found' });
  }
  const result = stopService(service);
  res.json(result);
});

// Free remote port
app.post('/api/free-port/:service', (req, res) => {
  const { service } = req.params;
  if (!services[service]) {
    return res.status(404).json({ success: false, message: 'سرویس یافت نشد' });
  }
  const result = freeRemotePort(service);
  res.json(result);
});

// Check port status
app.get('/api/port-status/:service', (req, res) => {
  const { service } = req.params;
  const svc = config.services[service];
  if (!svc) {
    return res.status(404).json({ success: false, message: 'سرویس یافت نشد' });
  }
  if (!svc.port) {
    return res.json({ success: true, port: null, inUse: false, message: 'پورت تعریف نشده' });
  }
  const status = checkRemotePort(svc.port);
  res.json({
    success: true,
    port: svc.port,
    inUse: status.inUse,
    pid: status.pid,
    message: status.inUse ? `پورت ${svc.port} اشغال است` : `پورت ${svc.port} آزاد است`
  });
});

// Get service logs
app.get('/api/logs/:service', (req, res) => {
  const { service } = req.params;
  if (!services[service]) {
    return res.status(404).json({ success: false, message: 'Service not found' });
  }
  res.json(services[service].logs);
});

app.listen(PORT, () => {
  console.log(`Management panel running at http://localhost:${PORT}`);
});
