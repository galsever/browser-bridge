declare const BBX_LEAN: boolean;
export const leanBuild = typeof BBX_LEAN !== 'undefined' && BBX_LEAN;

export function excludedMethod(method: string): boolean {
  return (
    leanBuild &&
    (method.startsWith('session.') ||
      method.startsWith('webmcp.') ||
      method === 'network.export_har' ||
      method === 'setup.install')
  );
}
