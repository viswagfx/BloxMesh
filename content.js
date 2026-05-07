// content.js

// Ensure JSZip is loaded (already added to content_scripts in manifest)

function getUserIdFromUrl() {
  const match = window.location.pathname.match(/\/users\/(\d+)\/profile/i);
  const id = match ? match[1] : null;
  console.log(`[Content] Extracted User ID from URL: ${id}`);
  return id;
}

function getUsernameFromProfile() {
  const handleElement = document.querySelector(".stylistic-alts-username");
  if (handleElement) {
    const handle = handleElement.innerText.trim().replace("@", "");
    console.log(`[Content] Extracted Username from handle: ${handle}`);
    return handle;
  }
  const nameElement = document.getElementById("profile-header-title-container-name");
  let name = nameElement ? nameElement.innerText.trim() : "Unknown";
  console.log(`[Content] Extracted Username from display name: ${name}`);
  return name;
}

function getHashUrl(hash, type = "t") {
  let st = 31;
  for (let ii = 0; ii < hash.length; ii++) st ^= hash[ii].charCodeAt(0);
  const url = `https://${type}${(st % 8).toString()}.rbxcdn.com/${hash}`;
  return url;
}

async function fetchWithBackground(type, params) {
  console.log(`[Content] Sending Message: ${type}`, params);
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type, ...params }, (response) => {
      console.log(`[Content] Received Response for ${type}:`, response);
      resolve(response);
    });
  });
}

const statusNotification = {
  element: null,
  inner: null,
  text: null,

  show(message) {
    if (!this.element) {
      this.element = document.createElement("div");
      this.element.className = "plr-download-status";
      this.element.innerHTML = `
        <div class="plr-status-text">Starting...</div>
        <div class="plr-progress-bar"><div class="plr-progress-inner"></div></div>
      `;
      document.body.appendChild(this.element);
      this.inner = this.element.querySelector(".plr-progress-inner");
      this.text = this.element.querySelector(".plr-status-text");
    }
    this.text.innerText = message;
    this.element.style.display = "flex";
  },

  setProgress(percent) {
    if (this.inner) this.inner.style.width = `${percent}%`;
  },

  hide(delay = 3000) {
    setTimeout(() => {
      if (this.element) this.element.style.display = "none";
    }, delay);
  }
};

async function downloadThumbnails(userId, username, zip) {
  const folder = zip.folder("Thumbnails");
  const types = [
    { name: "FullBody", url: `https://thumbnails.roblox.com/v1/users/avatar?userIds=${userId}&size=720x720&format=Png&isCircular=false` },
    { name: "Bust", url: `https://thumbnails.roblox.com/v1/users/avatar-bust?userIds=${userId}&size=420x420&format=Png&isCircular=false` },
    { name: "Headshot", url: `https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${userId}&size=720x720&format=Png&isCircular=false` }
  ];

  for (const type of types) {
    let imageUrl = null;
    const maxRetries = 3;

    for (let i = 0; i < maxRetries; i++) {
      statusNotification.show(`Fetching ${type.name}... ${i > 0 ? `(Wait...)` : ""}`);
      const resp = await fetchWithBackground("FETCH_RAW", { url: type.url });

      if (resp.success) {
        const data = JSON.parse(resp.data);
        const entry = data.data?.[0];
        if (entry && entry.imageUrl && entry.state === "Completed") {
          imageUrl = entry.imageUrl;
          break;
        }
      }
      if (i < maxRetries - 1) await new Promise(r => setTimeout(r, 2000));
    }

    if (imageUrl) {
      // Force 1680x1680 high resolution by hijacking the CDN URL
      const ultraUrl = imageUrl.replace(/\/\d+\/\d+\//, "/1680/1680/");
      const imageFile = await fetchWithBackground("FETCH_RAW", { url: ultraUrl, asArrayBuffer: true });
      if (imageFile.success) {
        folder.file(`${type.name}_${username}.png`, new Uint8Array(imageFile.data));
      }
    }
  }
}

function recenterOBJ(objText) {
  const lines = objText.split('\n');
  const vertices = [];
  
  for (let line of lines) {
    if (line.startsWith('v ')) {
      const parts = line.trim().split(/\s+/);
      if (parts.length >= 4) {
        vertices.push({
          x: parseFloat(parts[1]),
          y: parseFloat(parts[2]),
          z: parseFloat(parts[3])
        });
      }
    }
  }
  
  if (vertices.length === 0) return objText;
  
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  
  for (let v of vertices) {
    if (v.x < minX) minX = v.x;
    if (v.x > maxX) maxX = v.x;
    if (v.y < minY) minY = v.y;
    if (v.y > maxY) maxY = v.y;
    if (v.z < minZ) minZ = v.z;
    if (v.z > maxZ) maxZ = v.z;
  }
  
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  const centerZ = (minZ + maxZ) / 2;
  
  return lines.map(line => {
    if (line.startsWith('v ')) {
      const parts = line.trim().split(/\s+/);
      const x = (parseFloat(parts[1]) - centerX).toFixed(6);
      const y = (parseFloat(parts[2]) - centerY).toFixed(6);
      const z = (parseFloat(parts[3]) - centerZ).toFixed(6);
      return `v ${x} ${y} ${z}`;
    }
    return line;
  }).join('\n');
}

async function downloadAvatar(userId, username, zip, baseName) {
  const folder = zip.folder("Asset_Files");
  statusNotification.show("Fetching avatar metadata...");
  statusNotification.setProgress(10);

  let thumbJson = null;
  let entry = null;
  const maxRetries = 3;

  for (let i = 0; i < maxRetries; i++) {
    const response = await fetchWithBackground("FETCH_THUMBNAIL", { userId });
    if (response.success) {
      thumbJson = response.data;
      entry = (Array.isArray(thumbJson.data) && thumbJson.data[0]) || thumbJson;
      if (entry && entry.imageUrl) break;
    }
    if (i < maxRetries - 1) await new Promise(r => setTimeout(r, 1500));
  }

  if (!entry || !entry.imageUrl) {
    statusNotification.show("❌ No 3D avatar found.");
    return false;
  }

  statusNotification.show("Fetching 3D asset data...");
  const imageResp = await fetchWithBackground("FETCH_RAW", { url: entry.imageUrl });
  if (!imageResp.success) return false;

  const imageJson = JSON.parse(imageResp.data);
  const { obj, mtl, textures } = imageJson;

  statusNotification.show("Downloading mesh files...");
  const objUrl = getHashUrl(obj);
  const objTextResp = await fetchWithBackground("FETCH_RAW", { url: objUrl });
  if (objTextResp.success) {
    const centeredObj = recenterOBJ(objTextResp.data);
    folder.file(`${baseName}.obj`, centeredObj);
  }

  if (mtl) {
    const mtlUrl = getHashUrl(mtl);
    const mtlTextResp = await fetchWithBackground("FETCH_RAW", { url: mtlUrl });
    if (mtlTextResp.success) {
      let mtlText = mtlTextResp.data;
      const textureList = Array.isArray(textures) ? textures : [];
      for (let i = 0; i < textureList.length; i++) {
        const texHash = textureList[i];
        const texFilename = `texture_${i + 1}.png`;
        const texUrl = getHashUrl(texHash);
        statusNotification.show(`Downloading texture ${i + 1}...`);
        const texResp = await fetchWithBackground("FETCH_RAW", { url: texUrl, asArrayBuffer: true });
        if (texResp.success) {
          folder.file(texFilename, new Uint8Array(texResp.data));
          mtlText = mtlText.replace(new RegExp(texHash, "g"), texFilename);
        }
      }
      folder.file(`${baseName}.mtl`, mtlText);
    }
  }
  folder.file(`${baseName}_meta.json`, JSON.stringify(imageJson, null, 2));
  return true;
}

function showDownloadModal(userId, username) {
  const overlay = document.createElement("div");
  overlay.className = "plr-modal-overlay";
  overlay.innerHTML = `
    <div class="plr-modal">
      <h2>BloxMesh Export</h2>
      <p>Choose your extraction method for @${username}</p>
      <div class="plr-options">
        <button class="plr-opt-btn" data-type="avatar">📦 Only Avatar Files (.obj, .mtl)</button>
        <button class="plr-opt-btn" data-type="thumbnails">🖼️ Only Thumbnails (Full, Bust, Head)</button>
        <button class="plr-opt-btn" data-type="both">🔥 Both (Recommended)</button>
      </div>
      <div class="plr-close-btn">Cancel</div>
    </div>
  `;

  document.body.appendChild(overlay);

  const close = () => overlay.remove();
  overlay.querySelector(".plr-close-btn").onclick = close;
  overlay.onclick = (e) => { if (e.target === overlay) close(); };

  overlay.querySelectorAll(".plr-opt-btn").forEach(btn => {
    btn.onclick = async () => {
      const type = btn.getAttribute("data-type");
      close();

      const zip = new JSZip();
      const baseName = `User_${username}_${userId}`;
      let success = true;

      if (type === "avatar" || type === "both") {
        success = await downloadAvatar(userId, username, zip, baseName);
      }
      if ((type === "thumbnails" || type === "both") && success) {
        await downloadThumbnails(userId, username, zip);
      }

      if (success) {
        statusNotification.show("Finalizing ZIP...");
        const blob = await zip.generateAsync({ type: "blob" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `BloxMesh_${username}_${userId}.zip`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        statusNotification.show("✅ Success!");
        statusNotification.setProgress(100);
        statusNotification.hide();
      } else {
        statusNotification.show("❌ Failed.");
        statusNotification.hide();
      }
    };
  });
}

function injectButton() {
  if (document.querySelector(".plr-model-btn")) return;
  let container = document.querySelector(".buttons-show-on-desktop .button-container") ||
    document.querySelector(".buttons-show-on-mobile .button-container");

  if (!container) {
    const chatBtn = document.getElementById("user-profile-header-Chat");
    if (chatBtn) container = chatBtn.closest(".button-container") || chatBtn.parentElement;
  }
  if (!container) {
    container = document.getElementById("profile-header-title-container-name")?.parentElement;
  }
  if (!container) return;

  const btn = document.createElement("button");
  btn.className = "plr-model-btn";
  btn.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
    <span>Download Avatar Files</span>
  `;

  btn.onclick = (e) => {
    e.preventDefault();
    const userId = getUserIdFromUrl();
    const username = getUsernameFromProfile();
    if (!userId) return;
    showDownloadModal(userId, username);
  };

  const coverWrapper = document.querySelector(".avatar-thumbnail-container")?.closest(".relative");
  const nameParent = document.getElementById("profile-header-title-container-name")?.parentElement;

  if (coverWrapper) {
    btn.classList.add("plr-cover-btn");
    coverWrapper.appendChild(btn);
  } else if (nameParent) {
    nameParent.appendChild(btn);
    btn.style.marginLeft = "12px";
  } else {
    container.appendChild(btn);
  }
}

injectButton();
const observer = new MutationObserver(() => injectButton());
observer.observe(document.body, { childList: true, subtree: true });
