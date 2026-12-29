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
export const readTabLoadedScripts = unavailable;
export const createSourceResolver = () => ({ clear: idle, resolve: unavailable });
export const createEmulationController = () => ({
  detached: idle,
  reset: clear,
  status: () => ({ pendingReset: [] }),
  apply: unavailable,
});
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
