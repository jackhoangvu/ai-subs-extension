const DEFAULTS = {
  enabled: true,
  theme: "auto",
  density: "comfortable",
  hideShorts: false,
  stickyVideo: true,
  enhancedComments: true,
  searchFilters: true,
  tvMode: true,
  mutedTags: [],
  focusTags: []
};

const ids = Object.keys(DEFAULTS);
const statusNode = document.querySelector("#status");

function listToText(value) {
  return Array.isArray(value) ? value.join(", ") : "";
}

function textToList(value) {
  return value
    .split(/[,\n]/)
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
    .filter((item, index, list) => list.indexOf(item) === index);
}

function showStatus(text) {
  statusNode.textContent = text;
  clearTimeout(showStatus.timer);
  showStatus.timer = setTimeout(() => {
    statusNode.textContent = "";
  }, 1400);
}

async function load() {
  const stored = await chrome.storage.local.get(DEFAULTS);
  for (const id of ids) {
    const node = document.querySelector(`#${id}`);
    if (!node) continue;
    if (node.type === "checkbox") node.checked = Boolean(stored[id]);
    else if (node.tagName === "TEXTAREA") node.value = listToText(stored[id]);
    else node.value = stored[id];
  }
}

async function saveFrom(node) {
  const id = node.id;
  let value = node.value;
  if (node.type === "checkbox") value = node.checked;
  if (node.tagName === "TEXTAREA") value = textToList(node.value);
  await chrome.storage.local.set({ [id]: value });
  showStatus("Saved");
}

for (const id of ids) {
  const node = document.querySelector(`#${id}`);
  if (!node) continue;
  node.addEventListener("change", () => saveFrom(node));
  if (node.tagName === "TEXTAREA") {
    node.addEventListener("blur", () => saveFrom(node));
  }
}

document.querySelector("#reset").addEventListener("click", async () => {
  await chrome.storage.local.set(DEFAULTS);
  await load();
  showStatus("Reset");
});

load();
