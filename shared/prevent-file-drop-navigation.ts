export function preventFileDropNavigation() {
  function preventNavigation(event: DragEvent) {
    const transfer = event.dataTransfer;
    if (event.defaultPrevented || !transfer?.types.includes("Files")) return;
    event.preventDefault();
    if (event.type === "dragover") transfer.dropEffect = "none";
  }

  window.addEventListener("dragover", preventNavigation);
  window.addEventListener("drop", preventNavigation);
}
