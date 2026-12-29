// Optional controllers also receive lifecycle callbacks from the shared worker.
// Their RPCs are rejected before dispatch in the lean build.
function idle() {}
function inactive() {
  return false;
}
function unavailable(): never {
  throw new Error('Unavailable in BBX Lean');
}
async function clear() {}

export const pageRecorder = unavailable;
export const buildHar = unavailable;
export const createRecordingRequestHandler = () => unavailable;
export const createRecordingController = () => ({
  has: inactive,
  tabIds: () => [],
  handleDetach: idle,
  handleNetwork: idle,
  clear,
  clearTransportOwner: clear,
});
export const createJournalTransport = () => ({ handle: inactive, disconnect: idle });
export const createExtensionUpdateController = () => ({
  beginRequest: () => idle,
  handleMessage: inactive,
  disconnect: idle,
});
export const createWebMcpController = () => ({
  clearTab: clear,
  handleWindowRemoved: idle,
  handleMessage: inactive,
  handle: unavailable,
});
export function createAgentSetup() {
  document.querySelector<HTMLElement>('[data-view="agents"]')?.setAttribute('hidden', '');
  return {
    active: false,
    checking: false,
    reviewingInstall: false,
    resume: idle,
    update: idle,
    show: idle,
  };
}
