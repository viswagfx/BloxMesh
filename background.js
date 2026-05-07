// background.js

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  console.log(`[Background] Received Message: ${request.type}`, request);

  if (request.type === "CHECK_AUTH") {
    const url = "https://users.roblox.com/v1/users/authenticated";
    console.log(`[Background] Checking Auth: ${url}`);
    
    fetch(url, { credentials: "include" })
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        console.log(`[Background] Auth Response:`, data);
        if (data && data.name) {
          sendResponse({ success: true, username: data.name });
        } else {
          sendResponse({ success: false });
        }
      })
      .catch((err) => {
        console.error(`[Background] Auth Error:`, err);
        sendResponse({ success: false });
      });
    return true; // async
  }

  if (request.type === "FETCH_THUMBNAIL") {
    const url = `https://thumbnails.roblox.com/v1/users/avatar-3d?userId=${request.userId}`;
    console.log(`[Background] Fetching Thumbnail: ${url}`);
    
    fetch(url, {
      method: 'GET',
      credentials: 'include',
    })
      .then(async (response) => {
        const text = await response.text();
        console.log(`[Background] Thumbnail Response Status: ${response.status}`);
        try {
          const json = JSON.parse(text);
          sendResponse({ success: response.ok, data: json });
        } catch (e) {
          sendResponse({ success: false, error: "Invalid JSON response" });
        }
      })
      .catch((err) => {
        console.error(`[Background] Fetch Error:`, err);
        sendResponse({ success: false, error: err.message });
      });
    return true;
  }

  if (request.type === "FETCH_RAW") {
    console.log(`[Background] Fetching Raw Asset: ${request.url} (asArrayBuffer: ${request.asArrayBuffer || false})`);
    
    fetch(request.url)
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        
        if (request.asArrayBuffer) {
          const buffer = await response.arrayBuffer();
          const array = Array.from(new Uint8Array(buffer));
          sendResponse({ success: true, data: array });
        } else {
          const text = await response.text();
          sendResponse({ success: true, data: text });
        }
      })
      .catch((err) => {
        console.error(`[Background] Raw Fetch Error:`, err);
        sendResponse({ success: false, error: err.message });
      });
    return true;
  }
});
