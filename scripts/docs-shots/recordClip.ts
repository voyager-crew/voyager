import { execFileSync } from 'node:child_process';
import { constants, copyFileSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

import { Rig, pause } from './rig';

interface Scene {
  prepare?: (rig: Rig) => Promise<void>;
  default: (rig: Rig) => Promise<void>;
}

const example: Scene = {
  async prepare(rig) {
    // A fresh profile can show the tour after the panel shortcut becomes active.
    const until = Date.now() + 3000;
    while (Date.now() < until) {
      if (
        await rig.evalPage(
          `(() => { const button = document.querySelector('.gv-coach.--show .gv-coach-close'); button?.click(); return !!button; })()`,
        )
      )
        break;
      await pause(100);
    }
    await pause(300);
    await rig.click(820, 200);
    await rig.key('v', 'alt');
    await pause(900);
    await rig.panelElement('.search button');
  },
  async default(rig) {
    await rig.pclick('.search button');
    await pause(420);
    if (!(await rig.evalPanel(`document.activeElement?.matches('input[type=search]')`))) {
      throw new Error('The feature search did not receive focus');
    }
    for (const letter of 'Mermaid') {
      await rig.type(letter);
      await pause(115);
    }
    if (await rig.evalPage(`!!document.querySelector('.gv-coach.--show')`)) {
      throw new Error('A tour covered the search panel');
    }
    if (
      !(await rig.evalPanel(
        `document.body.innerText.includes('Mermaid') && !document.body.innerText.includes('WaveDrom') && document.querySelector('input[type=search]').value === 'Mermaid'`,
      ))
    ) {
      throw new Error('The feature search did not show Mermaid');
    }
  },
};

function encode(work: string, times: number[], end: number, out: string) {
  if (times.length < 2) throw new Error('No interaction captured');
  // Chrome emits frames only on changes. Preserve the time between them.
  const frames = times.map((time, i) => {
    const duration = Math.max(1, (times[i + 1] ?? end) - time) / 1000;
    return `file '${i}.jpg'\noption framerate 1000\nduration ${duration.toFixed(4)}`;
  });
  frames.push(`file '${times.length - 1}.jpg'\noption framerate 1000`);
  writeFileSync(join(work, 'frames.txt'), frames.join('\n') + '\n');
  const file = join(work, 'capture.mp4');
  execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-nostdin',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      'frames.txt',
      '-an',
      '-map_metadata',
      '-1',
      '-vf',
      'fps=30,format=yuv420p',
      '-c:v',
      'libx264',
      '-crf',
      '18',
      '-movflags',
      '+faststart',
      file,
    ],
    { cwd: work },
  );
  const seconds = Number(
    execFileSync(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file],
      { encoding: 'utf8' },
    ),
  );
  const bytes = statSync(file).size;
  if (!(seconds > 0 && seconds <= 12) || bytes > 1_500_000) {
    throw new Error(`Shorten the scene: ${seconds}s, ${bytes} bytes (limit 12s, 1500000 bytes)`);
  }
  mkdirSync(dirname(out), { recursive: true });
  copyFileSync(file, out, constants.COPYFILE_EXCL);
  console.log(`${out} · ${seconds}s · ${bytes} bytes · 30 fps · silent · fictional fixture`);
}

export async function recordClip(ws: string, work: string, out: string, script?: string) {
  const scene: Scene = script ? await import(pathToFileURL(resolve(script)).href) : example;
  const rig = await Rig.connect(ws);
  try {
    await rig.setup();
    const until = Date.now() + 15_000;
    while (
      !(await rig.evalPage('!!window.__replica && !!document.querySelector(".gv-ps-entry")'))
    ) {
      if (Date.now() >= until) throw new Error('Voyager did not load on the replica');
      await pause(120);
    }
    const { product } = await rig.cdp.send<{ product: string }>('Browser.getVersion');
    console.log(product);
    await scene.prepare?.(rig);

    const times: number[] = [];
    const firstFrame = Promise.withResolvers<void>();
    rig.cdp.onFrame = (base64) => {
      // Keep both endpoints and all received frames on the same monotonic clock.
      times.push(performance.now());
      writeFileSync(join(work, times.length - 1 + '.jpg'), Buffer.from(base64, 'base64'));
      firstFrame.resolve();
    };
    await rig.cdp.send(
      'Page.startScreencast',
      { format: 'jpeg', quality: 93, maxWidth: 1440, maxHeight: 900 },
      rig.page,
    );
    await Promise.race([
      firstFrame.promise,
      delay(5000, undefined, { ref: false }).then(() => {
        throw new Error('No first frame from Chrome');
      }),
    ]);
    const stopAt = async () => {
      await pause(450);
      await scene.default(rig);
      await pause(800);
      await rig.cdp.send('Page.stopScreencast', {}, rig.page);
      return performance.now();
    };
    const end = await Promise.race([
      stopAt(),
      delay(12_000, undefined, { ref: false }).then(() => {
        throw new Error('Recording exceeded 12s');
      }),
    ]);
    encode(work, times, end, out);
  } finally {
    rig.cdp.onFrame = undefined;
    rig.close();
  }
}
