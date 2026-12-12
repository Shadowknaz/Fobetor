/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {GameOverModal} from './components/GameOverModal';
import {MegastructureCanvas} from './components/MegastructureCanvas';
import {MinimalHud} from './components/MinimalHud';
import {PauseModal} from './components/PauseModal';
import {TitleOverlay} from './components/TitleOverlay';

export default function App() {
  return (
    <div className="relative w-full h-full overflow-hidden bg-[#07080a]">
      {/* Isolated Three.js WebGL Viewport */}
      <MegastructureCanvas />

      {/* Lightweight Compositor-Only Monochrome CRT Scanlines & Tube Vignette (Zero backdrop-filter) */}
      <div
        className="fixed inset-0 z-10 pointer-events-none crt-scanlines opacity-55"
        aria-hidden="true"
      />
      <div
        className="fixed inset-0 z-10 pointer-events-none crt-vignette"
        aria-hidden="true"
      />

      {/* Semantic DOM Game Shell Overlays */}
      <TitleOverlay />
      <MinimalHud />
      <PauseModal />
      <GameOverModal />
    </div>
  );
}
