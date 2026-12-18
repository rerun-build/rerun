export const STATIC_ASSET_RECOVERY_KEY = 'static-asset-recovery'
export const STATIC_ASSET_RETRY_DELAYS_MS = [5_000, 15_000, 30_000]

// While a deploy swaps containers, a page can get its HTML from one build and its files from the
// other, which answers 404: the page shows but never comes alive, even when Next's entry started and
// only some files are missing. DeployUpdateWatcher cannot help, being part of the JavaScript that
// failed, so this script is inline. `load` waits for every file the page asked for while loading, so
// a build file that fails before it leaves the page dead and reloads it, a few times, then gives up;
// one that fails later is a lazy chunk, the deploy watcher's job. A page that loads cleanly clears the count.
const SCRIPT = `(function(){var key=${JSON.stringify(STATIC_ASSET_RECOVERY_KEY)},delays=${JSON.stringify(STATIC_ASSET_RETRY_DELAYS_MS)},failed=false,loaded=false,scheduled=false;
function fromBuild(url){return typeof url==='string'&&/\\/_next\\/static\\/(chunks|css)\\//.test(url)}
function recover(){failed=true;if(scheduled)return;scheduled=true;try{var done=Number(window.sessionStorage.getItem(key))||0;if(done>=delays.length)return;window.setTimeout(function(){try{window.sessionStorage.setItem(key,String(done+1))}catch(e){return}window.location.reload()},delays[done])}catch(e){}}
window.addEventListener('error',function(event){var target=event.target;if(!loaded&&target&&target!==window&&(fromBuild(target.src)||fromBuild(target.href)))recover()},true);
window.addEventListener('load',function(){try{var entries=window.performance.getEntriesByType('resource');for(var i=0;i<entries.length;i++){if(fromBuild(entries[i].name)&&entries[i].responseStatus>=400){recover();break}}}catch(e){}loaded=true;if(!failed){try{window.sessionStorage.removeItem(key)}catch(e){}}})})()`

export function StaticAssetRecovery() {
    return <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />
}
