declare const BBX_LEAN: boolean;
export const leanBuild = typeof BBX_LEAN !== 'undefined' && BBX_LEAN;

export function excludedMethod(method: string, params?: Record<string, unknown>): boolean {
  return (
    leanBuild &&
    (method.startsWith('session.') ||
      method.startsWith('emulation.') ||
      method === 'page.extract_content' ||
      (method === 'page.get_console' && params?.resolveSources === true) ||
      method.startsWith('webmcp.') ||
      method === 'network.export_har' ||
      method === 'setup.install')
  );
}
