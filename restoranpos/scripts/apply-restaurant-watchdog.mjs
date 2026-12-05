import fs from 'node:fs';

/*
 * The core watchdog never fired: a ping that timed out still resolved (with an error) before the
 * miss check ran, so a hung core was never restarted. The till showed "nüvə cavab vermədi" and an
 * endless "yüklənir" with empty tables until someone closed and reopened the program.
 * Now only a successful pong counts, three misses restart the core (print jobs it was holding are
 * re-queued on start), and a crash loop retries after 30 s instead of stopping for good.
 */
const marker = '/* POS_WATCHDOG */';
const url = new URL('../index.js', import.meta.url);
let source = fs.readFileSync(url, 'utf8');
if (!source.includes(marker)) {
  for (const [from, to] of [
    ['.then(s=>{n=!0,s.success&&(this.missedBeats=0,this.recordBusy(s.data))})',
      `.then(s=>{${marker}s.success&&(n=!0,this.missedBeats=0,this.recordBusy(s.data))})`],
    ['this.drainQueueWithError("E_CRASH_LOOP","POS nüvəsi təkrar-təkrar dayanır");return}',
      'this.drainQueueWithError("E_CRASH_LOOP","POS nüvəsi təkrar-təkrar dayanır");this.restartTimer&&clearTimeout(this.restartTimer),this.restartTimer=setTimeout(()=>{this.state==="crash_loop"&&!this.stopping&&(w.info("crash_loop_retry"),this.crashTimestamps=[],this.attempt=0,this.spawnCore())},3e4);return}'],
  ]) {
    if (source.split(from).length !== 2) throw new Error(`Unexpected main bundle: ${from.slice(0, 80)}`);
    source = source.replace(from, to);
  }
  fs.writeFileSync(url, source);
}
