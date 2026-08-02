'use strict';

const MAX_LONG_EDGE = 3200;
const MAX_JPEG_BYTES = 14 * 1024 * 1024;
const JPEG_QUALITY = 0.92;
const API_TIMEOUT_MS = 180_000;
const HEALTH_TIMEOUT_MS = 12_000;
const URL_STORAGE_KEY = 'bet-slip-backend-url';
const TOKEN_STORAGE_KEY = 'bet-slip-app-token';

const state = {
  slipType: 'A02',
  image: null,
  busy: false,
  busyMode: '',
  deferredInstallPrompt: null,
  toastTimer: null,
};

const byId = (id) => document.getElementById(id);

const elements = {
  offlineBanner: byId('offlineBanner'),
  networkBadge: byId('networkBadge'),
  networkText: byId('networkText'),
  installButton: byId('installButton'),
  settingsPanel: byId('settingsPanel'),
  connectionSummary: byId('connectionSummary'),
  backendUrl: byId('backendUrl'),
  appToken: byId('appToken'),
  clearTokenButton: byId('clearTokenButton'),
  saveSettingsButton: byId('saveSettingsButton'),
  healthButton: byId('healthButton'),
  healthResult: byId('healthResult'),
  typeGrid: byId('typeGrid'),
  cameraInput: byId('cameraInput'),
  libraryInput: byId('libraryInput'),
  cameraButton: byId('cameraButton'),
  libraryButton: byId('libraryButton'),
  emptyPreview: byId('emptyPreview'),
  imageFigure: byId('imageFigure'),
  imagePreview: byId('imagePreview'),
  imageMeta: byId('imageMeta'),
  errorPanel: byId('errorPanel'),
  errorText: byId('errorText'),
  transcribeButton: byId('transcribeButton'),
  transcribeButtonText: byId('transcribeButtonText'),
  progressPanel: byId('progressPanel'),
  progressTitle: byId('progressTitle'),
  progressText: byId('progressText'),
  resultSection: byId('resultSection'),
  validationBanner: byId('validationBanner'),
  validationIcon: byId('validationIcon'),
  validationTitle: byId('validationTitle'),
  validationSummary: byId('validationSummary'),
  warningsPanel: byId('warningsPanel'),
  warningsList: byId('warningsList'),
  uncertaintiesPanel: byId('uncertaintiesPanel'),
  uncertaintiesList: byId('uncertaintiesList'),
  resultTypePill: byId('resultTypePill'),
  resultText: byId('resultText'),
  copyButton: byId('copyButton'),
  shareButton: byId('shareButton'),
  iosInstallDialog: byId('iosInstallDialog'),
  closeInstallDialog: byId('closeInstallDialog'),
  toast: byId('toast'),
};

function safeStorageGet(storage, key) {
  try {
    return storage.getItem(key) || '';
  } catch {
    return '';
  }
}

function safeStorageSet(storage, key, value) {
  try {
    if (value) storage.setItem(key, value);
    else storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

function isLocalHostname(hostname) {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

function isPrivateNetworkHostname(hostname) {
  if (isLocalHostname(hostname)) return true;
  const value = String(hostname || '').replace(/^\[|\]$/g, '').toLowerCase();
  const octets = value.split('.').map(Number);
  if (octets.length === 4 && octets.every((part) => Number.isInteger(part) && part >= 0 && part <= 255)) {
    return octets[0] === 10 ||
      (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
      (octets[0] === 192 && octets[1] === 168) ||
      (octets[0] === 169 && octets[1] === 254);
  }
  return value === '::1' || value.startsWith('fc') || value.startsWith('fd') || value.startsWith('fe80:');
}

function normalizeBackendUrl(rawValue) {
  const value = String(rawValue || '').trim();
  if (!value) throw new Error('请先在“连接设置”填写 HTTPS 后端网址。');

  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('后端网址格式不正确，请填写完整的 https:// 地址。');
  }

  if (url.username || url.password) {
    throw new Error('后端网址不能包含用户名或密码。');
  }
  if (url.search || url.hash) {
    throw new Error('后端网址不能包含查询参数或 # 片段。');
  }

  const localHttpAllowed =
    url.protocol === 'http:' &&
    window.location.protocol === 'http:' &&
    (url.origin === window.location.origin ||
      (isPrivateNetworkHostname(url.hostname) &&
        isPrivateNetworkHostname(window.location.hostname)));
  if (url.protocol !== 'https:' && !localHttpAllowed) {
    throw new Error('GitHub Pages 请使用 HTTPS 后端；HTTP 只限同一私人网络内测试。');
  }

  return url.toString().replace(/\/+$/, '');
}

function endpoint(baseUrl, path) {
  return `${baseUrl.replace(/\/+$/, '')}${path}`;
}

function currentToken() {
  return elements.appToken.value.trim();
}

function requestHeaders(includeJson = false) {
  const headers = {};
  if (includeJson) headers['Content-Type'] = 'application/json';
  const token = currentToken();
  if (token) headers['x-app-token'] = token;
  return headers;
}

function showToast(message) {
  window.clearTimeout(state.toastTimer);
  elements.toast.textContent = message;
  elements.toast.hidden = false;
  state.toastTimer = window.setTimeout(() => {
    elements.toast.hidden = true;
  }, 2200);
}

function showError(message) {
  elements.errorText.textContent = message;
  elements.errorPanel.hidden = false;
}

function clearError() {
  elements.errorPanel.hidden = true;
  elements.errorText.textContent = '';
}

function setProgress(visible, title = '', text = '') {
  elements.progressPanel.hidden = !visible;
  if (title) elements.progressTitle.textContent = title;
  if (text) elements.progressText.textContent = text;
}

function setBusy(mode = '') {
  state.busy = Boolean(mode);
  state.busyMode = mode;

  const controls = [
    elements.cameraButton,
    elements.libraryButton,
    elements.saveSettingsButton,
    elements.healthButton,
    ...elements.typeGrid.querySelectorAll('[data-slip-type]'),
  ];
  controls.forEach((control) => {
    control.disabled = state.busy;
  });

  elements.transcribeButton.disabled = state.busy || !state.image;
  if (mode === 'image') {
    elements.transcribeButtonText.textContent = '正在处理照片…';
  } else if (mode === 'transcribe') {
    elements.transcribeButtonText.textContent = '正在识别并校验…';
  } else {
    elements.transcribeButtonText.textContent = `开始转录 ${state.slipType}`;
  }
}

function selectSlipType(slipType) {
  if (!['A02', 'N90', 'H591', 'P141'].includes(slipType)) return;
  state.slipType = slipType;
  elements.typeGrid.querySelectorAll('[data-slip-type]').forEach((button) => {
    const selected = button.dataset.slipType === slipType;
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-checked', String(selected));
  });
  elements.transcribeButtonText.textContent = `开始转录 ${slipType}`;
  elements.resultSection.hidden = true;
  clearError();
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function decodeImage(file) {
  if ('createImageBitmap' in window) {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        close: () => bitmap.close(),
      };
    } catch {
      // Older Safari versions fall back to an HTMLImageElement below.
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = 'async';
    image.src = objectUrl;
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('浏览器无法读取这张图片，请改用 JPEG 或 PNG。'));
    });
    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      close: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error;
  }
}

function canvasToJpeg(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('浏览器无法压缩这张图片，请重新拍摄。'));
      },
      'image/jpeg',
      JPEG_QUALITY,
    );
  });
}

async function prepareImage(file) {
  const decoded = await decodeImage(file);
  try {
    if (!decoded.width || !decoded.height) {
      throw new Error('图片尺寸无效，请重新拍摄或选择其他图片。');
    }

    const longestEdge = Math.max(decoded.width, decoded.height);
    const scale = Math.min(1, MAX_LONG_EDGE / longestEdge);
    const width = Math.max(1, Math.round(decoded.width * scale));
    const height = Math.max(1, Math.round(decoded.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('当前浏览器无法处理图片，请更新浏览器后重试。');

    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.drawImage(decoded.source, 0, 0, width, height);

    const blob = await canvasToJpeg(canvas);
    if (blob.size > MAX_JPEG_BYTES) {
      throw new Error(
        `压缩后的图片仍有 ${formatBytes(blob.size)}，超过 14 MB。请降低相机分辨率后重试。`,
      );
    }

    return { blob, width, height };
  } finally {
    decoded.close();
  }
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const value = typeof reader.result === 'string' ? reader.result : '';
      const comma = value.indexOf(',');
      if (comma < 0 || !value.slice(comma + 1)) {
        reject(new Error('无法编码图片，请重新选择。'));
        return;
      }
      resolve(value.slice(comma + 1));
    };
    reader.onerror = () => reject(new Error('无法读取图片，请重新选择。'));
    reader.readAsDataURL(blob);
  });
}

async function handleSelectedFile(file) {
  if (!file) return;
  if (file.type && !file.type.startsWith('image/')) {
    showError('请选择照片文件。');
    return;
  }

  clearError();
  elements.resultSection.hidden = true;
  setBusy('image');
  setProgress(true, '正在优化照片', '正在自动校正方向、缩放并转换为清晰的 JPEG。');

  try {
    const prepared = await prepareImage(file);
    if (state.image?.previewUrl) URL.revokeObjectURL(state.image.previewUrl);

    const previewUrl = URL.createObjectURL(prepared.blob);
    state.image = {
      blob: prepared.blob,
      width: prepared.width,
      height: prepared.height,
      previewUrl,
      base64: '',
    };

    elements.imagePreview.src = previewUrl;
    elements.imageMeta.textContent = `${prepared.width} × ${prepared.height} · ${formatBytes(prepared.blob.size)}`;
    elements.emptyPreview.hidden = true;
    elements.imageFigure.hidden = false;
    showToast('照片已自动优化');
  } catch (error) {
    showError(error instanceof Error ? error.message : '图片处理失败，请重试。');
  } finally {
    setProgress(false);
    setBusy('');
  }
}

function updateConnectionSummary() {
  const savedUrl = safeStorageGet(localStorage, URL_STORAGE_KEY);
  if (!savedUrl) {
    elements.connectionSummary.textContent = '尚未设置后端';
    return;
  }
  try {
    elements.connectionSummary.textContent = `已连接到 ${new URL(savedUrl).host}`;
  } catch {
    elements.connectionSummary.textContent = '后端网址需要修正';
  }
}

function saveSettings(showConfirmation = true) {
  const baseUrl = normalizeBackendUrl(elements.backendUrl.value);
  if (!safeStorageSet(localStorage, URL_STORAGE_KEY, baseUrl)) {
    throw new Error('浏览器无法保存后端网址，请检查隐私模式或储存权限。');
  }
  safeStorageSet(sessionStorage, TOKEN_STORAGE_KEY, currentToken());
  elements.backendUrl.value = baseUrl;
  updateConnectionSummary();
  if (showConfirmation) showToast('连接设置已保存');
  return baseUrl;
}

function setHealthResult(kind, message) {
  elements.healthResult.className = `health-result ${kind ? `is-${kind}` : ''}`.trim();
  elements.healthResult.textContent = message;
  elements.healthResult.hidden = false;
}

async function fetchJson(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    const rawText = await response.text();
    let payload = null;
    if (rawText) {
      try {
        payload = JSON.parse(rawText);
      } catch {
        payload = rawText;
      }
    }

    if (!response.ok) {
      throw makeResponseError(response, payload);
    }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new Error('服务器返回了无法识别的内容。');
    }
    return payload;
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new Error('等待服务器超时，请检查网络后重试。');
    }
    if (error instanceof TypeError) {
      throw new Error('无法连接服务器。请检查 HTTPS 地址、跨域设置和网络状态。');
    }
    throw error;
  } finally {
    window.clearTimeout(timer);
  }
}

function makeResponseError(response, payload) {
  const errorObject = payload && typeof payload === 'object' ? payload.error : null;
  const code = errorObject && typeof errorObject === 'object' ? String(errorObject.code || '') : '';
  const rawMessage =
    errorObject && typeof errorObject === 'object' && typeof errorObject.message === 'string'
      ? errorObject.message
      : '';
  const requestId =
    payload && typeof payload === 'object' && typeof payload.requestId === 'string'
      ? payload.requestId
      : response.headers.get('x-request-id') || '';

  const messages = {
    UNAUTHORIZED: 'APP_TOKEN 缺失或不正确，请在连接设置中重新填写。',
    BODY_TOO_LARGE: '图片资料超过服务器上限，请降低相机分辨率后重试。',
    IMAGE_TOO_LARGE: '图片超过服务器上限，请降低相机分辨率后重试。',
    IMAGE_REQUIRED: '没有收到图片，请重新选择照片。',
    MIME_TYPE_REQUIRED: '图片格式资料缺失，请重新选择照片。',
    MIME_TYPE_MISMATCH: '图片格式不一致，请重新拍摄或选择其他图片。',
    UNSUPPORTED_IMAGE_TYPE: '服务器不支持这张图片的格式，请改用 JPEG。',
    INVALID_BASE64: '图片编码无效，请重新选择照片。',
    INVALID_IMAGE_DATA: '图片数据损坏或格式不受支持，请重新选择照片。',
    INVALID_SLIP_TYPE: '单式无效，请重新选择 A02、N90、H591 或 P141。',
    OPENAI_API_KEY_MISSING: '后端尚未配置 OpenAI API key。',
    OPENAI_TIMEOUT: 'AI 识别超时，请稍后重试。',
    OPENAI_UNAVAILABLE: 'AI 服务暂时无法连接，请稍后重试。',
    OPENAI_REQUEST_FAILED: 'AI 服务拒绝了这次请求，请检查后端模型和额度。',
    MODEL_REFUSAL: 'AI 无法处理这张图片，请换一张更清楚的照片。',
    SKILL_NOT_FOUND: '后端缺少投注单转录规则，请联系管理员。',
    SKILL_READ_FAILED: '后端无法读取投注单转录规则，请联系管理员。',
  };

  let message = messages[code];
  if (!message && /[\u3400-\u9fff]/.test(rawMessage)) message = rawMessage;
  if (!message && response.status === 401) message = messages.UNAUTHORIZED;
  if (!message && response.status === 413) message = messages.BODY_TOO_LARGE;
  if (!message && response.status === 429) message = '请求较多，请稍后再试。';
  if (!message && response.status >= 500) message = '服务器暂时无法处理，请稍后重试。';
  if (!message) message = `请求失败（${response.status}）。`;
  if (requestId) message += ` 请求编号：${requestId}`;

  const error = new Error(message);
  error.code = code;
  error.status = response.status;
  error.requestId = requestId;
  return error;
}

async function checkHealth({ silent = false } = {}) {
  if (!navigator.onLine) {
    if (!silent) setHealthResult('warning', '当前离线，恢复网络后再检查。');
    return;
  }

  let baseUrl;
  try {
    baseUrl = normalizeBackendUrl(elements.backendUrl.value);
  } catch (error) {
    if (!silent) setHealthResult('error', error.message);
    return;
  }

  if (!silent) {
    elements.healthButton.disabled = true;
    setHealthResult('', '正在检查服务器…');
  }

  try {
    const health = await fetchJson(
      endpoint(baseUrl, '/health'),
      { method: 'GET', headers: requestHeaders(false), cache: 'no-store' },
      HEALTH_TIMEOUT_MS,
    );
    const mode = health.mock ? 'Mock 演示模式' : `模型 ${health.model || '已配置'}`;
    const authNote = health.authenticationRequired
      ? currentToken()
        ? '，已填写 APP_TOKEN'
        : '，服务要求 APP_TOKEN，请填写后再转录'
      : '，无需 APP_TOKEN';

    if (health.ready) {
      setHealthResult('good', `连接正常：${mode}${authNote}。`);
    } else {
      setHealthResult('warning', `服务器已响应但尚未就绪：${mode}${authNote}。`);
    }
  } catch (error) {
    setHealthResult('error', error instanceof Error ? error.message : '连接检查失败。');
  } finally {
    elements.healthButton.disabled = false;
  }
}

function listStrings(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (typeof item === 'string') return item.trim();
      if (item && typeof item === 'object') {
        return String(item.message || item.text || item.reason || '').trim();
      }
      return '';
    })
    .filter(Boolean);
}

function uniqueStrings(values) {
  return values.filter((item, index) => values.indexOf(item) === index);
}

function renderList(panel, list, values) {
  list.replaceChildren();
  values.forEach((value) => {
    const item = document.createElement('li');
    item.textContent = value;
    list.appendChild(item);
  });
  panel.hidden = values.length === 0;
}

function renderResult(payload) {
  if (typeof payload.text !== 'string' || !payload.text.trim()) {
    throw new Error('服务器没有返回转录文字，请重试。');
  }

  const validation =
    payload.validation && typeof payload.validation === 'object' ? payload.validation : {};
  let status = typeof validation.status === 'string' ? validation.status.toLowerCase() : 'unknown';
  const warnings = uniqueStrings([
    ...listStrings(validation.warnings),
    ...listStrings(validation.issues),
  ]);
  const uncertainties = uniqueStrings(listStrings(payload.uncertainties));
  if (!['passed', 'warning', 'failed'].includes(status)) {
    status = warnings.length || uncertainties.length ? 'warning' : 'unknown';
  }

  const presentation = {
    passed: { icon: '✓', title: '校验通过', summary: '没有发现需要人工处理的规则问题' },
    warning: {
      icon: '!',
      title: '建议复核',
      summary: `发现 ${warnings.length + uncertainties.length} 项需要留意`,
    },
    failed: {
      icon: '×',
      title: '校验未通过',
      summary: '文字仍可编辑使用，请根据下方提示逐项修正',
    },
    unknown: { icon: '?', title: '校验状态未知', summary: '请人工核对转录内容' },
  }[status];

  elements.validationBanner.className = `validation-banner is-${status}`;
  elements.validationIcon.textContent = presentation.icon;
  elements.validationTitle.textContent = presentation.title;
  elements.validationSummary.textContent = presentation.summary;
  renderList(elements.warningsPanel, elements.warningsList, warnings);
  renderList(elements.uncertaintiesPanel, elements.uncertaintiesList, uncertainties);

  elements.resultText.value = payload.text.trim();
  const displayedType = payload.slipType || state.slipType;
  elements.resultTypePill.textContent = payload.mock
    ? `${displayedType} · MOCK`
    : displayedType;
  elements.resultSection.hidden = false;
  window.setTimeout(() => {
    elements.resultSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, 60);
}

async function transcribe() {
  clearError();
  if (!state.image) {
    showError('请先拍摄或选择一张投注单图片。');
    return;
  }
  if (!navigator.onLine) {
    showError('当前离线，恢复网络后再开始转录。');
    return;
  }

  let baseUrl;
  try {
    baseUrl = normalizeBackendUrl(elements.backendUrl.value);
  } catch (error) {
    elements.settingsPanel.open = true;
    showError(error.message);
    return;
  }

  setBusy('transcribe');
  elements.resultSection.hidden = true;
  setProgress(true, '正在逐栏识别并校验', '复杂单据可能需要约两分钟，请不要关闭页面。');

  try {
    if (!state.image.base64) {
      state.image.base64 = await blobToBase64(state.image.blob);
    }
    const payload = await fetchJson(
      endpoint(baseUrl, '/api/transcribe'),
      {
        method: 'POST',
        headers: requestHeaders(true),
        cache: 'no-store',
        body: JSON.stringify({
          slipType: state.slipType,
          mimeType: 'image/jpeg',
          imageBase64: state.image.base64,
        }),
      },
      API_TIMEOUT_MS,
    );
    renderResult(payload);
  } catch (error) {
    showError(error instanceof Error ? error.message : '转录失败，请重试。');
  } finally {
    setProgress(false);
    setBusy('');
  }
}

async function copyResult() {
  const text = elements.resultText.value;
  if (!text.trim()) return;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      elements.resultText.focus();
      elements.resultText.select();
      if (!document.execCommand('copy')) throw new Error('copy failed');
    }
    showToast('已复制到剪贴板');
  } catch {
    showError('浏览器无法自动复制，请长按结果文字后手动复制。');
  }
}

async function shareResult() {
  const text = elements.resultText.value;
  if (!text.trim()) return;
  if (!navigator.share) {
    showToast('此浏览器不支持系统分享，请使用复制功能');
    return;
  }
  try {
    await navigator.share({ title: `${state.slipType} 转录结果`, text });
  } catch (error) {
    if (error?.name !== 'AbortError') showError('无法打开系统分享，请重试。');
  }
}

function isIosDevice() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}

function updateInstallButton() {
  elements.installButton.hidden = isStandalone() || (!state.deferredInstallPrompt && !isIosDevice());
}

async function installApp() {
  if (state.deferredInstallPrompt) {
    const prompt = state.deferredInstallPrompt;
    state.deferredInstallPrompt = null;
    await prompt.prompt();
    await prompt.userChoice;
    updateInstallButton();
    return;
  }

  if (isIosDevice()) {
    const safari = /safari/i.test(navigator.userAgent) && !/crios|fxios|edgios/i.test(navigator.userAgent);
    if (!safari) {
      showToast('请先用 Safari 打开此页面，再添加到主屏幕');
      return;
    }
    if (typeof elements.iosInstallDialog.showModal === 'function') {
      elements.iosInstallDialog.showModal();
    } else {
      window.alert('点击 Safari 的“分享”，然后选择“添加到主屏幕”。');
    }
  }
}

function updateNetworkState() {
  const online = navigator.onLine;
  elements.offlineBanner.hidden = online;
  elements.networkBadge.classList.toggle('is-offline', !online);
  elements.networkText.textContent = online ? '在线' : '离线';
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (window.location.protocol !== 'https:' && !isLocalHostname(window.location.hostname)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {
      // The app remains fully usable online when service-worker registration fails.
    });
  });
}

function bindEvents() {
  elements.typeGrid.addEventListener('click', (event) => {
    const button = event.target.closest('[data-slip-type]');
    if (button && !button.disabled) selectSlipType(button.dataset.slipType);
  });

  elements.cameraButton.addEventListener('click', () => elements.cameraInput.click());
  elements.libraryButton.addEventListener('click', () => elements.libraryInput.click());
  elements.cameraInput.addEventListener('change', async () => {
    const file = elements.cameraInput.files?.[0];
    elements.cameraInput.value = '';
    await handleSelectedFile(file);
  });
  elements.libraryInput.addEventListener('change', async () => {
    const file = elements.libraryInput.files?.[0];
    elements.libraryInput.value = '';
    await handleSelectedFile(file);
  });

  elements.appToken.addEventListener('input', () => {
    safeStorageSet(sessionStorage, TOKEN_STORAGE_KEY, currentToken());
  });
  elements.clearTokenButton.addEventListener('click', () => {
    elements.appToken.value = '';
    safeStorageSet(sessionStorage, TOKEN_STORAGE_KEY, '');
    showToast('当前分页的 APP_TOKEN 已清除');
  });
  elements.saveSettingsButton.addEventListener('click', () => {
    clearError();
    try {
      saveSettings(true);
    } catch (error) {
      showError(error.message);
      elements.settingsPanel.open = true;
    }
  });
  elements.healthButton.addEventListener('click', () => checkHealth());
  elements.transcribeButton.addEventListener('click', transcribe);
  elements.copyButton.addEventListener('click', copyResult);
  elements.shareButton.addEventListener('click', shareResult);
  elements.installButton.addEventListener('click', installApp);
  elements.closeInstallDialog.addEventListener('click', () => elements.iosInstallDialog.close());

  window.addEventListener('online', () => {
    updateNetworkState();
    showToast('网络已恢复');
  });
  window.addEventListener('offline', updateNetworkState);
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    state.deferredInstallPrompt = event;
    updateInstallButton();
  });
  window.addEventListener('appinstalled', () => {
    state.deferredInstallPrompt = null;
    updateInstallButton();
    showToast('App 已安装');
  });
  window.addEventListener('beforeunload', () => {
    if (state.image?.previewUrl) URL.revokeObjectURL(state.image.previewUrl);
  });
}

function initialize() {
  let savedUrl = safeStorageGet(localStorage, URL_STORAGE_KEY);
  if (!savedUrl && window.location.port === '8787' && /^https?:$/.test(window.location.protocol)) {
    savedUrl = window.location.origin;
    safeStorageSet(localStorage, URL_STORAGE_KEY, savedUrl);
  }
  const sessionToken = safeStorageGet(sessionStorage, TOKEN_STORAGE_KEY);
  elements.backendUrl.value = savedUrl;
  elements.appToken.value = sessionToken;
  elements.settingsPanel.open = !savedUrl;
  elements.shareButton.hidden = !navigator.share;

  updateConnectionSummary();
  updateNetworkState();
  updateInstallButton();
  selectSlipType('A02');
  bindEvents();
  registerServiceWorker();

  if (savedUrl && navigator.onLine) {
    window.setTimeout(() => checkHealth({ silent: true }), 350);
  }
}

initialize();
