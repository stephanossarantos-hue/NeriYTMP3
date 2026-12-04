const $ = (selector) => document.querySelector(selector);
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

function setProgress(value, label) {
  const safe = Math.max(0, Math.min(100, Math.round(value)));
  bar.style.width = `${safe}%`;
  percent.textContent = `${safe}%`;
  if (label) statusText.textContent = label;
}

function showError(message) {
  errorBox.textContent = message;
  errorBox.hidden = false;
}

convertBtn.addEventListener("click", async () => {
  errorBox.hidden = true;
  resultBox.hidden = true;

  let parsed;
  try {
    parsed = new URL(urlInput.value.trim());
    if (!["http:", "https:"].includes(parsed.protocol)) throw new Error();
  } catch {
    showError("Enter a valid http:// or https:// direct video-file URL.");
    urlInput.focus();
    return;
  }

  convertBtn.disabled = true;
  statusBox.hidden = false;
  setProgress(5, "Contacting Nerizps server…");
  statusNote.textContent = "The server is fetching your direct video link.";
  try {
    setProgress(15, "Downloading source video…");
    const response = await fetch("/api/convert", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: parsed.href, bitrate: $("#quality").value })
    });

    if (!response.ok) {
      let message = "Conversion failed. Please try another direct video link.";
      try {
        const payload = await response.json();
        if (payload.error) message = payload.error;
      } catch {}
      throw new Error(message);
    }

    setProgress(88, "Preparing your MP3…");
    const blob = await response.blob();
    if (!blob.size) throw new Error("The server returned an empty MP3 file.");

    const objectUrl = URL.createObjectURL(blob);
    const disposition = response.headers.get("Content-Disposition") || "";
    const match = disposition.match(/filename="?([^";]+)"?/i);
    const filename = match ? match[1] : "nerizps-audio.mp3";
    downloadLink.href = objectUrl;
    downloadLink.download = filename;
    resultInfo.textContent = `MP3 · ${(blob.size / 1048576).toFixed(2)} MB · ${$("#quality").value}`;
    setProgress(100, "Conversion complete");
    statusNote.textContent = "Your audio is ready to save.";
    resultBox.hidden = false;
    downloadLink.addEventListener("click", () => {
      setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
    }, { once: true });
  } catch (error) {
    setProgress(0, "Could not convert this link");
    statusNote.textContent = "No audio file was created.";
    showError(error.message || "Unexpected server error.");
  } finally {
    convertBtn.disabled = false;
  }
});

urlInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") convertBtn.click();
});
urlInput.addEventListener("input", () => { errorBox.hidden = true; });
