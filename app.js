const $ = (selector) => document.querySelector(selector);
const form = $("#convertForm");
const urlInput = $("#videoUrl");
const convertBtn = $("#convertBtn");
const statusBox = $("#status");
const statusText = $("#statusText");
const percent = $("#percent");
const bar = $("#bar");
const statusNote = $("#statusNote");
const errorBox = $("#error");
const resultBox = $("#result");
const downloadLink = $("#download");
const resultInfo = $("#resultInfo");
const assistInline = $("#assistInline");
const API_BASE = (document.querySelector('meta[name="api-base"]')?.content || "").replace(/\/$/, "");
let activeObjectUrl = null;

function setProgress(value, label) {
  const safe = Math.max(0, Math.min(100, Math.round(value)));
  bar.style.width = `${safe}%`;
  percent.textContent = `${safe}%`;
  if (label) statusText.textContent = label;
}

function buildAssistantUrl(base, error) {
  const prompt = `I am using a video-to-MP3 website. Please help me understand this error and suggest safe troubleshooting steps. I only convert content I own or have permission to use. Error: ${error}`;
  const url = new URL(base);
  url.searchParams.set("q", prompt);
  return url.href;
}

function showError(message) {
  errorBox.textContent = message;
  errorBox.hidden = false;
  assistInline.hidden = false;
  const chatgpt = buildAssistantUrl("https://chatgpt.com/", message);
  const claude = buildAssistantUrl("https://claude.ai/new", message);
  $("#chatgptLink").href = chatgpt;
  $("#claudeLink").href = claude;
  $("#helpChatgpt").href = chatgpt;
  $("#helpClaude").href = claude;
}

$("#pasteBtn").addEventListener("click", async () => {
  try {
    urlInput.value = await navigator.clipboard.readText();
    urlInput.dispatchEvent(new Event("input", { bubbles: true }));
    urlInput.focus();
  } catch {
    urlInput.focus();
    errorBox.textContent = "Clipboard access is unavailable. Paste your link into the field manually.";
    errorBox.hidden = false;
  }
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  errorBox.hidden = true;
  assistInline.hidden = true;
  resultBox.hidden = true;
  statusBox.hidden = true;
  if (activeObjectUrl) URL.revokeObjectURL(activeObjectUrl);

  let parsed;
  try {
    parsed = new URL(urlInput.value.trim());
    if (!["http:", "https:"].includes(parsed.protocol)) throw new Error();
  } catch {
    showError("Please enter a valid YouTube link or direct video URL beginning with http:// or https://.");
    urlInput.focus();
    return;
  }

  convertBtn.disabled = true;
  $(".button-label").textContent = "Preparing…";
  statusBox.hidden = false;
  setProgress(8, "Connecting to the converter…");
  statusNote.textContent = "Your video is processed temporarily by the conversion server.";
  try {
    setProgress(20, "Preparing your audio…");
    const response = await fetch(`${API_BASE}/api/convert`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: parsed.href, bitrate: $("#quality").value })
    });

    if (!response.ok) {
      let message = `Conversion failed (HTTP ${response.status}).`;
      try {
        const payload = await response.json();
        if (payload.error) message = payload.error;
      } catch {}
      throw new Error(message);
    }

    setProgress(80, "Finishing your MP3…");
    const blob = await response.blob();
    if (!blob.size) throw new Error("The server returned an empty MP3 file. Please try another video.");

    activeObjectUrl = URL.createObjectURL(blob);
    const disposition = response.headers.get("Content-Disposition") || "";
    const match = disposition.match(/filename\*?=(?:UTF-8''|\")?([^\";]+)/i);
    let filename = match ? decodeURIComponent(match[1].replace(/"/g, "")) : "neri-audio.mp3";
    if (!filename.toLowerCase().endsWith(".mp3")) filename += ".mp3";
    downloadLink.href = activeObjectUrl;
    downloadLink.download = filename;
    resultInfo.textContent = `MP3 · ${(blob.size / 1048576).toFixed(2)} MB · ${$("#quality").value}`;
    setProgress(100, "Your conversion is complete.");
    statusNote.textContent = "Your audio is ready to save.";
    resultBox.hidden = false;
  } catch (error) {
    setProgress(0, "We couldn’t convert that link.");
    statusNote.textContent = "Check the link and try one of the troubleshooting options below.";
    const networkMessage = error instanceof TypeError
      ? `Could not reach the conversion server (${API_BASE || "same site"}). The GitHub Pages front end needs the Node backend to be running; see the repository deployment instructions.`
      : (error.message || "Unexpected server error.");
    showError(networkMessage);
  } finally {
    convertBtn.disabled = false;
    $(".button-label").textContent = "Convert to MP3";
  }
});

urlInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") form.requestSubmit();
});
urlInput.addEventListener("input", () => {
  errorBox.hidden = true;
  assistInline.hidden = true;
});
