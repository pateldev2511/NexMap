/** Does this WebGL renderer name mean "drawn by the CPU"? Chrome, Firefox, Mesa and Windows. */
export function isSoftwareRenderer(name: string): boolean {
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
}
