// Records a Playwright page through CDP screencast (JPEG frames with timestamps) and turns it into an H.264 MP4
// at real-time speed. Better quality than Playwright's VP8 recordVideo, and needs only the system ffmpeg.
import fs from 'node:fs';import path from 'node:path';import {execFileSync} from 'node:child_process';
export async function screencast(page, file, {quality = 92} = {}) {
  const dir = file + '.frames'; fs.rmSync(dir, {recursive: true, force: true}); fs.mkdirSync(dir, {recursive: true});
  const cdp = await page.context().newCDPSession(page), frames = [];let stopped = false;
  cdp.on('Page.screencastFrame', async ({data, metadata, sessionId}) => {
    if (stopped) return;
    const f = path.join(dir, String(frames.length).padStart(5, '0') + '.jpg');
    fs.writeFileSync(f, Buffer.from(data, 'base64')); frames.push({f, t: metadata.timestamp});
    await cdp.send('Page.screencastFrameAck', {sessionId}).catch(() => {});
  });
  const vp = page.viewportSize();
  await cdp.send('Page.startScreencast', {format: 'jpeg', quality, maxWidth: vp.width * 2, maxHeight: vp.height * 2, everyNthFrame: 1});
  return async () => {
    const end = Date.now() / 1000;stopped = true;
    await cdp.send('Page.stopScreencast').catch(() => {});
    if (!frames.length) throw Error('no frames recorded for ' + file);
    const list = frames.map((x, i) => `file '${x.f}'\nduration ${Math.max(0.001, ((frames[i + 1]?.t ?? end) - x.t)).toFixed(4)}\n`).join('') + `file '${frames.at(-1).f}'\n`;
    fs.writeFileSync(dir + '/list.txt', list);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', dir + '/list.txt', '-vf', 'fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p', '-c:v', 'libx264', '-crf', '16', '-preset', 'medium', file]);
    fs.rmSync(dir, {recursive: true, force: true});
    return file;
  };
}
