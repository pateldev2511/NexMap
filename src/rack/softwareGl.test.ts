import { expect, it } from 'vitest';
import { isSoftwareRenderer } from './softwareGl';

it('recognises CPU renderers, and leaves real graphics cards alone', () => {
  for (const n of [
    'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
    'llvmpipe (LLVM 19.1.7, 256 bits)',
    'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'Apple Software Renderer',
  ]) expect(isSoftwareRenderer(n), n).toBe(true);
  for (const n of [
    'ANGLE (NVIDIA, NVIDIA GeForce RTX 5070 Ti Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)',
    'Apple M3',
    'Adreno (TM) 740',
  ]) expect(isSoftwareRenderer(n), n).toBe(false);
});
