/** Names under which browsers draw 3D on the processor. That works, at a few frames a second. */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render/i;

/** `?3d=on` and `?3d=off` in the address override every check below. */
export const asked3D = () => new URLSearchParams(window.location.search).get("3d");

/** Whether this machine can draw the jaw live. If not, visitors get still pictures of it. */
export function canDraw3D(): boolean {
  const asked = asked3D();
  if (asked) return asked !== "off";
  try {
    const gl = document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: true });
    if (!gl) return false;
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension("WEBGL_lose_context")?.loseContext(); // give it straight back
    return !SOFTWARE.test(name);
  } catch {
    return false;
  }
}
