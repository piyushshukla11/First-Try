// Post-processing + graphics quality presets.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { FXAAPass } from 'three/examples/jsm/postprocessing/FXAAPass.js';

export const QUALITY = {
  low: { ratio: 0.8, shadows: false, shadowSize: 1024, ao: false, bloom: false, msaa: 0, fxaa: true },
  medium: { ratio: 1, shadows: true, shadowSize: 1024, ao: false, bloom: true, msaa: 4, fxaa: false },
  high: { ratio: 1.5, shadows: true, shadowSize: 2048, ao: true, bloom: true, msaa: 4, fxaa: false },
};

export function createPost(renderer, scene, camera, vm) {
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  const render = new RenderPass(scene, camera);
  const ao = new GTAOPass(scene, camera, 1, 1);
  ao.updateGtaoMaterial({ radius: 0.45, distanceExponent: 1.2, thickness: 1.2, scale: 1, samples: 12 });
  ao.blendIntensity = 0.85;
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.28, 0.3, 1.7);
  const output = new OutputPass();
  const fxaa = new FXAAPass();
  composer.addPass(render);
  composer.addPass(ao);
  if (vm) {
    // first-person weapon on top, with its own depth so it never sinks into walls
    const vmPass = new RenderPass(vm.scene, vm.camera);
    vmPass.clear = false;
    vmPass.clearDepth = true;
    composer.addPass(vmPass);
  }
  composer.addPass(bloom);
  composer.addPass(output);
  composer.addPass(fxaa);

  let q = QUALITY.medium;
  let w = 1;
  let h = 1;
  const apply = () => {
    const ratio = Math.min(window.devicePixelRatio || 1, q.ratio);
    renderer.setPixelRatio(ratio);
    composer.setPixelRatio(ratio);
    composer.setSize(w, h);
    ao.enabled = q.ao;
    bloom.enabled = q.bloom;
    fxaa.enabled = q.fxaa;
    composer.renderTarget1.samples = q.msaa;
    composer.renderTarget2.samples = q.msaa;
  };
  return {
    setQuality(name) {
      q = QUALITY[name] || QUALITY.medium;
      apply();
      return q;
    },
    setSize(width, height) {
      w = width;
      h = height;
      apply();
    },
    render() {
      composer.render();
    },
    passes: { ao, bloom, fxaa },
  };
}
