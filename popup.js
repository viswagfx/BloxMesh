// popup.js

document.addEventListener("DOMContentLoaded", async () => {
  const statusBadge = document.getElementById("statusBadge");

  // Check auth through background script
  chrome.runtime.sendMessage({ type: "CHECK_AUTH" }, (response) => {
    if (response && response.success) {
      statusBadge.innerText = `Logged in as @${response.username}`;
      statusBadge.style.color = "#00ff7f";
      statusBadge.style.background = "rgba(0, 255, 127, 0.1)";
    } else {
      statusBadge.innerText = "Logged Out";
      statusBadge.style.color = "#ff3b3b";
      statusBadge.style.background = "rgba(255, 59, 59, 0.1)";
    }
    // Explicitly remove any borders
    statusBadge.style.border = "none";
  });
});
