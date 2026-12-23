import { activeChannels, channelInfo, requiredHands } from '../core/setup.mjs';
import { t } from '../i18n.mjs';
const fallback=[false,false,false,false,true,true,true,true];
export function renderResults(summary, demo=false, channels=fallback) {
  document.querySelector('#result-accuracy').textContent=`${Math.round(summary.accuracy)}%`;
  document.querySelector('#result-points').textContent=summary.points.toLocaleString();
  document.querySelector('#result-combo').textContent=summary.combo;
  document.querySelector('#result-demo').textContent=demo?t('demoResult'):'';
  const rows=document.querySelector('#finger-results');rows.replaceChildren();
  const active=activeChannels(channels);
  const both=requiredHands(channels)===2;
  for(const finger of summary.fingers){
    const info=channelInfo(active[finger.lane]??active[0]??4);
    const label=`${both?`${t(info.hand==='left'?'leftShort':'rightShort')} `:''}${t(info.finger)}`;
    const row=document.createElement('div');row.className='finger-row';
    const name=document.createElement('span');name.textContent=label;name.title=label;
    const accuracy=document.createElement('div');accuracy.className='accuracy-track';
    const fill=document.createElement('i');fill.style.width=`${finger.accuracy||0}%`;
    const percent=document.createElement('b');percent.textContent=finger.accuracy===null?'—':`${Math.round(finger.accuracy)}%`;
    accuracy.append(fill,percent);
    const timing=document.createElement('div');timing.className='timing-track';
    const dot=document.createElement('i');dot.style.left=`calc(${50+Math.max(-140,Math.min(140,finger.error||0))/140*50}% - 2px)`;dot.hidden=finger.error===null;
    const ms=document.createElement('b');ms.textContent=finger.error===null?'—':`${finger.error>0?'+':''}${Math.round(finger.error)}`;
    timing.append(dot,ms);row.append(name,accuracy,timing);
    row.setAttribute('aria-label',`${label}: ${percent.textContent}, ${ms.textContent} ms, ${finger.hits}/${finger.total}`);
    rows.append(row);
  }
  const error=summary.error===null?t('noTiming'):`${summary.error>0?'+':''}${Math.round(summary.error)} ms`;
  document.querySelector('#result-detail').textContent=t('detail',{n:summary.total,ms:error});
}
