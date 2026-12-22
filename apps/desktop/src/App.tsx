import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createStarterProject, downloadBlob, downloadProject, parseProjectJson } from './project';
import { encodeMidi } from './midi';
import { invoke } from '@tauri-apps/api/core';
import type { SonoraProject, Track, AutomationPoint, AutomationParameter } from './types';
import { ARRANGEMENT_BEATS, getTrackClips, expandTrackNotes, findClipStart, clipsOverlap, moveClipBetweenTracks, duplicateArrangementSection, moveArrangementSection, stretchArrangementSection, MAX_CLIPS_PER_TRACK } from './arrangement';

const noteName = (n:number) => ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'][n%12]+(Math.floor(n/12)-1);
export default function App() {
 const [project,setProject]=useState<SonoraProject>(createStarterProject);
 const [selected,setSelected]=useState('track-drums');
 const [selectedClipId,setSelectedClipId]=useState('clip-drums-a');
 const [audioUrl,setAudioUrl]=useState('');
 const [audioName,setAudioName]=useState('');
 const [playing,setPlaying]=useState(false);
 const [rendering,setRendering]=useState(false);
 const [realtimePlaying,setRealtimePlaying]=useState(false);
 const [realtimePaused,setRealtimePaused]=useState(false);
 const [audioDevice,setAudioDevice]=useState('');
 const [masterPeak,setMasterPeak]=useState(0);
 const [masterRms,setMasterRms]=useState(0);
 const [playhead,setPlayhead]=useState(0);
 const [loopEnabled,setLoopEnabled]=useState(false);
 const [loopStartBeat,setLoopStartBeat]=useState(0);
 const [loopEndBeat,setLoopEndBeat]=useState(ARRANGEMENT_BEATS);
 const [arrangementZoom,setArrangementZoom]=useState(1);
 const [sectionStart,setSectionStart]=useState(0);
 const [sectionEnd,setSectionEnd]=useState(16);
 const [sectionDestinationStart,setSectionDestinationStart]=useState(16);
 const [sectionNewEnd,setSectionNewEnd]=useState(24);
 const [metronomeEnabled,setMetronomeEnabled]=useState(false);
 const [automationParameter,setAutomationParameter]=useState<AutomationParameter>('volume');
 const [automationMode,setAutomationMode]=useState<'read'|'write'|'touch'|'latch'>('read');
 const [recordingTrackId,setRecordingTrackId]=useState<string|null>(null);
 const [touchActive,setTouchActive]=useState(false);
 const [latchActive,setLatchActive]=useState(false);
 const recordingUndoStarted=useRef(false);
 const recordingSampleInFlight=useRef(false);
 const automationDragRef=useRef<string|null>(null);
 const [snap,setSnap]=useState(0.25);
 const [horizontalZoom,setHorizontalZoom]=useState(1);
 const [verticalZoom,setVerticalZoom]=useState(1);
 const [pitchTop,setPitchTop]=useState(72);
 const [rangeStart,setRangeStart]=useState(0);
 const [rangeEnd,setRangeEnd]=useState(16);
 const [selectedNoteIds,setSelectedNoteIds]=useState<string[]>([]);
 const [canUndo,setCanUndo]=useState(false);
 const [canRedo,setCanRedo]=useState(false);
 const [canUndoArrangement,setCanUndoArrangement]=useState(false);
 const [canRedoArrangement,setCanRedoArrangement]=useState(false);
 const arrangementUndoStack=useRef<{tracks:Track[];selected:string;selectedClipId:string}[]>([]);
 const arrangementRedoStack=useRef<{tracks:Track[];selected:string;selectedClipId:string}[]>([]);
 const undoStack=useRef<{trackId:string;clipId?:string;notes:Track['notes']}[]>([]);
 const redoStack=useRef<{trackId:string;clipId?:string;notes:Track['notes']}[]>([]);
 const arrangementDragRef=useRef<{trackId:string;clipId:string;mode:'move'|'resize';startX:number;laneWidth:number;start:number;duration:number;grabOffsetBeats:number;targetTrackId:string;beforeTracks:Track[];beforeSelected:string;beforeClipId:string}|null>(null);
 const [marquee,setMarquee]=useState<{startBeat:number;endBeat:number;startPitch:number;endPitch:number}|null>(null);
 const marqueeRef=useRef<{startBeat:number;endBeat:number;startPitch:number;endPitch:number}|null>(null);
 const suppressCellClick=useRef(false);
 const dragRef=useRef<{mode:'move'|'resize';ids:string[];startX:number;startY:number;laneWidth:number;notes:Track['notes'];beforeNotes:Track['notes']}|null>(null);
 const clipboardRef=useRef<{pitch:number;start:number;duration:number;velocity:number}[]>([]);
 useEffect(()=>{setSelectedNoteIds([]);},[selected,selectedClipId]);
 const audio=useRef<HTMLAudioElement>(null);
 const projectFile=useRef<HTMLInputElement>(null);
 const baseTrack=project.tracks.find(t=>t.id===selected)??project.tracks.find(t=>t.kind==='instrument')??project.tracks[0];
 const activeClip=baseTrack?.kind==='instrument'?(getTrackClips(baseTrack).find(clip=>clip.id===selectedClipId)??getTrackClips(baseTrack)[0]):undefined;
 const track=baseTrack?.kind==='instrument'?(activeClip?{...baseTrack,notes:activeClip.notes??baseTrack.notes}:{...baseTrack,notes:[]}):baseTrack;
 const count=useMemo(()=>project.tracks.reduce((n,t)=>n+(t.kind==='instrument'?expandTrackNotes(t).length:t.notes.length),0),[project]);
 const visiblePitches=useMemo(()=>Array.from({length:25},(_,i)=>pitchTop-i),[pitchTop]);
 const pianoRowHeight=27*verticalZoom;
 useEffect(()=>()=>{if(audioUrl)URL.revokeObjectURL(audioUrl);},[audioUrl]);
 useEffect(()=>{
  if(!realtimePlaying)return;
  const timer=window.setInterval(()=>{
   void Promise.all([invoke<boolean>('realtime_preview_status'),invoke<number>('realtime_preview_position')]).then(([active,position])=>{
    setPlayhead(Math.min(ARRANGEMENT_BEATS,position));
    if(!active)setRealtimePlaying(false);
   }).catch(()=>setRealtimePlaying(false));
  },100);
  return ()=>window.clearInterval(timer);
 },[realtimePlaying]);
 function cloneTracks(tracks:Track[]):Track[]{return tracks.map(item=>({...item,notes:item.notes.map(note=>({...note})),clips:item.clips?.map(clip=>({...clip,notes:clip.notes?.map(note=>({...note}))}))}));}
 function refreshArrangementHistory(){setCanUndoArrangement(arrangementUndoStack.current.length>0);setCanRedoArrangement(arrangementRedoStack.current.length>0);}
 function pushArrangementUndo(){arrangementUndoStack.current.push({tracks:cloneTracks(project.tracks),selected,selectedClipId});if(arrangementUndoStack.current.length>100)arrangementUndoStack.current.shift();arrangementRedoStack.current=[];refreshArrangementHistory();}
 function applyArrangementHistory(direction:'undo'|'redo'){
  const source=direction==='undo'?arrangementUndoStack.current:arrangementRedoStack.current;
  const destination=direction==='undo'?arrangementRedoStack.current:arrangementUndoStack.current;
  const entry=source.pop();if(!entry)return;
  destination.push({tracks:cloneTracks(project.tracks),selected,selectedClipId});
  setProject(p=>({...p,updatedAt:new Date().toISOString(),tracks:cloneTracks(entry.tracks)}));
  setSelected(entry.selected);setSelectedClipId(entry.selectedClipId);setSelectedNoteIds([]);refreshArrangementHistory();
 }
 function undoArrangement(){applyArrangementHistory('undo');}
 function redoArrangement(){applyArrangementHistory('redo');}
 function addClip(){

  if(!baseTrack||baseTrack.kind!=='instrument')return;
  const clips=getTrackClips(baseTrack);
  if(clips.length>=MAX_CLIPS_PER_TRACK)return;
  const start=findClipStart(clips,16,snap);
  if(start===null){window.alert('No free 16-beat space remains on this track. Shorten or move an existing clip first.');return;}
  const clip={id:crypto.randomUUID(),name:`Clip ${clips.length+1}`,start,duration:16,notes:[]};
  pushArrangementUndo();
  setProject(p=>({...p,updatedAt:new Date().toISOString(),tracks:p.tracks.map(t=>t.id===baseTrack.id?{...t,clips:[...clips,clip].sort((a,b)=>a.start-b.start)}:t)}));
  setSelectedClipId(clip.id);setSelectedNoteIds([]);
 }
 function duplicateClip(){
  if(!baseTrack||baseTrack.kind!=='instrument')return;
  const clips=getTrackClips(baseTrack);const source=clips.find(clip=>clip.id===selectedClipId)??clips[0];
  if(!source||clips.length>=MAX_CLIPS_PER_TRACK)return;
  const start=findClipStart(clips,source.duration,snap);
  if(start===null){window.alert('No free space is available for this clip. Shorten another clip first.');return;}
  const clip={...source,id:crypto.randomUUID(),name:source.name+' copy',start,notes:(source.notes??baseTrack.notes).map(note=>({...note,id:crypto.randomUUID()}))};
  pushArrangementUndo();
  setProject(p=>({...p,updatedAt:new Date().toISOString(),tracks:p.tracks.map(t=>t.id===baseTrack.id?{...t,clips:[...clips,clip].sort((a,b)=>a.start-b.start)}:t)}));
  setSelectedClipId(clip.id);setSelectedNoteIds([]);
 }
 function removeClip(){
  if(!baseTrack||baseTrack.kind!=='instrument')return;
  const clips=getTrackClips(baseTrack);if(clips.length<=1)return;
  const next=clips.filter(clip=>clip.id!==selectedClipId);
  pushArrangementUndo();
  setProject(p=>({...p,updatedAt:new Date().toISOString(),tracks:p.tracks.map(t=>t.id===baseTrack.id?{...t,clips:next}:t)}));
  setSelectedClipId(next[0]?.id??'');setSelectedNoteIds([]);
 }
 function moveClip(){
  if(!baseTrack||baseTrack.kind!=='instrument')return;
  const clips=getTrackClips(baseTrack);const current=clips.find(clip=>clip.id===selectedClipId);if(!current)return;
  const target=findClipStart(clips,current.duration,snap,current.id);
  if(target===null||target===current.start)return;
  pushArrangementUndo();
  setProject(p=>({...p,updatedAt:new Date().toISOString(),tracks:p.tracks.map(t=>t.id===baseTrack.id?{...t,clips:clips.map(clip=>clip.id===current.id?{...clip,start:target}:clip).sort((a,b)=>a.start-b.start)}:t)}));
 }
 function setAutomationPoints(trackId:string,parameter:AutomationParameter,points:AutomationPoint[],recordHistory=false){
  const target=project.tracks.find(item=>item.id===trackId);
  if(!target||target.kind!=='instrument')return;
  if(recordHistory)pushArrangementUndo();
  const ordered=[...points].sort((a,b)=>a.beat-b.beat);
  const sorted=ordered.map((point,index)=>({...point,beat:Math.max(index*0.001,Math.min(ARRANGEMENT_BEATS-(ordered.length-1-index)*0.001,point.beat))}));
  const updatedAutomation={...target.automation,[parameter]:sorted};
  setProject(p=>({...p,updatedAt:new Date().toISOString(),tracks:p.tracks.map(item=>item.id===trackId?{...item,automation:updatedAutomation}:item)}));
  syncRealtimeAutomation(trackId,updatedAutomation);
 }
 function syncRealtimeAutomation(trackId:string,automation:Track['automation']){
  if(!realtimePlaying)return;
  const trackIndex=project.tracks.filter(item=>item.kind==='instrument').findIndex(item=>item.id===trackId);
  if(trackIndex<0)return;
  const encode=(points:AutomationPoint[]|undefined)=> (points??[]).map(point=>({beat:point.beat,value:point.value,interpolation:point.interpolation??'linear'}));
  void invoke('update_realtime_automation',{trackIndex,volumeAutomation:encode(automation?.volume),panAutomation:encode(automation?.pan)}).catch(error=>console.warn('SONORA live automation update failed:',error));
 }
 function recordAutomationSample(trackId:string,parameter:AutomationParameter,value:number,nativeBeat:number){
  const current=project.tracks.find(item=>item.id===trackId);
  if(!current||current.kind!=='instrument')return;
  const beat=Math.max(0,Math.min(ARRANGEMENT_BEATS,Math.round(nativeBeat/snap)*snap));
  const points=current.automation?.[parameter]??[];
  const existing=points.findIndex(point=>Math.abs(point.beat-beat)<0.0001);
  if(existing<0&&points.length>=256)return;
  if(!recordingUndoStarted.current){pushArrangementUndo();recordingUndoStarted.current=true;}
  const next=existing>=0?points.map((point,index)=>index===existing?{...point,value}:point):[...points,{id:crypto.randomUUID(),beat,value,interpolation:'linear' as const}];
  const ordered=next.sort((a,b)=>a.beat-b.beat);
  const updatedAutomation={...current.automation,[parameter]:ordered};
  setProject(p=>({...p,updatedAt:new Date().toISOString(),tracks:p.tracks.map(item=>item.id===trackId?{...item,automation:updatedAutomation}:item)}));
  syncRealtimeAutomation(trackId,updatedAutomation);
 }
 function handleMixerChange(item:Track,parameter:AutomationParameter,value:number){
  setRecordingTrackId(item.id);
  const next=parameter==='volume'?{...item,volume:value}:{...item,pan:value};
  update(next);
  if(realtimePlaying){
   const trackIndex=project.tracks.filter(trackItem=>trackItem.kind==='instrument').findIndex(trackItem=>trackItem.id===item.id);
   if(trackIndex>=0)void invoke('update_realtime_track_mix',{trackIndex,volume:next.volume,pan:next.pan,muted:next.muted,solo:next.solo}).catch(error=>console.warn('SONORA live mixer update failed:',error));
  }
 }
 useEffect(()=>{
  if(!realtimePlaying)return;
  const timer=window.setInterval(()=>{void invoke<number>('realtime_preview_peak').then(setMasterPeak).catch(()=>setMasterPeak(0));void invoke<number>('realtime_preview_rms').then(setMasterRms).catch(()=>setMasterRms(0));},100);
  return ()=>window.clearInterval(timer);
 },[realtimePlaying]);
 useEffect(()=>{
  if(!realtimePlaying||realtimePaused)return;
  const shouldRecord=automationMode==='write'||(automationMode==='touch'&&touchActive)||(automationMode==='latch'&&latchActive);
  if(!shouldRecord)return;
  const targetId=automationMode==='write'?(recordingTrackId??selected):recordingTrackId;
  if(!targetId)return;
  const target=project.tracks.find(item=>item.id===targetId);
  if(!target||target.kind!=='instrument')return;
  const value=automationParameter==='volume'?target.volume:target.pan;
  const timer=window.setInterval(()=>{
   if(recordingSampleInFlight.current)return;
   recordingSampleInFlight.current=true;
   void invoke<number>('realtime_preview_position')
    .then(nativeBeat=>recordAutomationSample(target.id,automationParameter,value,nativeBeat))
    .catch(error=>console.warn('SONORA automation position sampling failed:',error))
    .finally(()=>{recordingSampleInFlight.current=false;});
  },50);
  return ()=>window.clearInterval(timer);
 },[realtimePlaying,realtimePaused,automationMode,touchActive,latchActive,recordingTrackId,selected,automationParameter,snap,project]);
 function automationCoordinates(event:ReactPointerEvent<HTMLDivElement>){
  const bounds=event.currentTarget.getBoundingClientRect();
  const beat=Math.max(0,Math.min(ARRANGEMENT_BEATS,(event.clientX-bounds.left)/bounds.width*ARRANGEMENT_BEATS));
  const ratio=Math.max(0,Math.min(1,(event.clientY-bounds.top)/bounds.height));
  const value=automationParameter==='volume'?1-ratio:1-ratio*2;
  return {beat,value};
 }
 function beginAutomationPointer(event:ReactPointerEvent<HTMLDivElement>){
  if(!baseTrack)return;
  const pointButton=(event.target as HTMLElement).closest('[data-automation-point]') as HTMLElement|null;
  if(pointButton){
   event.preventDefault();event.stopPropagation();
   const id=pointButton.dataset.automationPoint;
   if(!id)return;
   pushArrangementUndo();automationDragRef.current=id;
   event.currentTarget.setPointerCapture(event.pointerId);
   return;
  }
  const {beat,value}=automationCoordinates(event);
  const points=baseTrack.automation?.[automationParameter]??[];
  if(points.length>=256)return;
  const point={id:crypto.randomUUID(),beat,value,interpolation:'linear' as const};
  setAutomationPoints(baseTrack.id,automationParameter,[...points,point],true);
 }
 function moveAutomationPointer(event:ReactPointerEvent<HTMLDivElement>){
  const id=automationDragRef.current;if(!id||!baseTrack)return;
  const {beat,value}=automationCoordinates(event);
  const points=baseTrack.automation?.[automationParameter]??[];
  setAutomationPoints(baseTrack.id,automationParameter,points.map(point=>point.id===id?{...point,beat,value}:point));
 }
 function endAutomationPointer(){automationDragRef.current=null;}
 function removeAutomationPoint(id:string){
  if(!baseTrack)return;
  const points=baseTrack.automation?.[automationParameter]??[];
  setAutomationPoints(baseTrack.id,automationParameter,points.filter(point=>point.id!==id),true);
 }
 function automationY(value:number){return automationParameter==='volume'?(1-value)*100:((1-value)/2)*100;}
 function duplicateSection(){
  const start=Math.max(0,Math.min(ARRANGEMENT_BEATS-snap,Math.round(sectionStart/snap)*snap));
  const end=Math.max(start+snap,Math.min(ARRANGEMENT_BEATS,Math.round(sectionEnd/snap)*snap));
  const result=duplicateArrangementSection(project.tracks,start,end);
  if(!result){window.alert('Cannot duplicate this section. Ensure it contains complete MIDI clips, the next section fits in the timeline, and destination tracks have no overlapping clips.');return;}
  pushArrangementUndo();
  setProject(p=>({...p,updatedAt:new Date().toISOString(),tracks:result.tracks}));
  setSelected(result.firstTrackId);setSelectedClipId(result.firstClipId);setSelectedNoteIds([]);
 }
 function moveSection(){
  const start=Math.max(0,Math.min(ARRANGEMENT_BEATS-snap,Math.round(sectionStart/snap)*snap));
  const end=Math.max(start+snap,Math.min(ARRANGEMENT_BEATS,Math.round(sectionEnd/snap)*snap));
  const destinationStart=Math.max(0,Math.min(ARRANGEMENT_BEATS-(end-start),Math.round(sectionDestinationStart/snap)*snap));
  const result=moveArrangementSection(project.tracks,start,end,destinationStart);
  if(!result){window.alert('Cannot move this section. Ensure it contains complete MIDI clips, the destination fits the timeline, does not overlap the source range, and has no clip collisions.');return;}
  pushArrangementUndo();
  setProject(p=>({...p,updatedAt:new Date().toISOString(),tracks:result.tracks}));
  setSelected(result.firstTrackId);setSelectedClipId(result.firstClipId);setSelectedNoteIds([]);
 }
 function stretchSection(){
  const start=Math.max(0,Math.min(ARRANGEMENT_BEATS-snap,Math.round(sectionStart/snap)*snap));
  const end=Math.max(start+snap,Math.min(ARRANGEMENT_BEATS,Math.round(sectionEnd/snap)*snap));
  const newEnd=Math.max(start+snap,Math.min(ARRANGEMENT_BEATS,Math.round(sectionNewEnd/snap)*snap));
  const result=stretchArrangementSection(project.tracks,start,end,newEnd,snap);
  if(!result){window.alert('Cannot stretch this section. Ensure it contains complete MIDI clips, the new end fits the timeline, each transformed clip remains within 16 beats, and no clip or note collisions are created.');return;}
  pushArrangementUndo();
  setProject(p=>({...p,updatedAt:new Date().toISOString(),tracks:result.tracks}));
  setSelected(result.firstTrackId);setSelectedClipId(result.firstClipId);setSelectedNoteIds([]);
 }
 async function loopSelectedSection(){await updateLoopRange(sectionStart,sectionEnd);}
 function beginClipPointer(event:ReactPointerEvent<HTMLElement>,trackId:string,clipId:string){
  if(event.button!==0)return;
  const lane=event.currentTarget.parentElement;
  const bounds=lane?.getBoundingClientRect();
  const clipBounds=event.currentTarget.getBoundingClientRect();
  const sourceTrack=project.tracks.find(item=>item.id===trackId);
  const source=sourceTrack?getTrackClips(sourceTrack).find(item=>item.id===clipId):undefined;
  if(!bounds||!source)return;
  event.preventDefault();event.stopPropagation();
  const captureTarget=event.currentTarget.closest('.arrangement-scroll') as HTMLElement|null;
  captureTarget?.setPointerCapture(event.pointerId);
  setSelected(trackId);setSelectedClipId(clipId);setSelectedNoteIds([]);
  arrangementDragRef.current={trackId,clipId,mode:event.clientX>=clipBounds.right-10?'resize':'move',startX:event.clientX,laneWidth:bounds.width,start:source.start,duration:source.duration,grabOffsetBeats:Math.max(0,Math.min(source.duration,(event.clientX-clipBounds.left)/bounds.width*ARRANGEMENT_BEATS)),targetTrackId:trackId,beforeTracks:cloneTracks(project.tracks),beforeSelected:selected,beforeClipId:selectedClipId};
 }
 function moveClipPointer(event:ReactPointerEvent<HTMLElement>){
  const drag=arrangementDragRef.current;if(!drag)return;
  if(drag.mode==='resize'){
   const delta=Math.round(((event.clientX-drag.startX)/drag.laneWidth*ARRANGEMENT_BEATS)/snap)*snap;
   const nextDuration=Math.max(snap,Math.min(16,ARRANGEMENT_BEATS-drag.start,Math.round((drag.duration+delta)/snap)*snap));
   const candidate={start:drag.start,duration:nextDuration};
   const owner=project.tracks.find(item=>getTrackClips(item).some(clip=>clip.id===drag.clipId));
   if(!owner||owner.kind!=='instrument')return;
   const others=getTrackClips(owner).filter(clip=>clip.id!==drag.clipId);
   if(others.some(other=>clipsOverlap(candidate,other)))return;
   setProject(p=>({...p,updatedAt:new Date().toISOString(),tracks:p.tracks.map(t=>t.id!==owner.id?t:{...t,clips:getTrackClips(t).map(clip=>clip.id===drag.clipId?{...clip,...candidate}:clip).sort((x,y)=>x.start-y.start)})}));
   return;
  }
  const hit=document.elementFromPoint(event.clientX,event.clientY) as HTMLElement|null;
  const row=hit?.closest<HTMLElement>('[data-track-id]');
  const targetId=row?.dataset.trackId;
  const targetLane=row?.querySelector<HTMLElement>('.track-clips');
  const laneBounds=targetLane?.getBoundingClientRect();
  const target=project.tracks.find(item=>item.id===targetId);
  if(!target||target.kind!=='instrument'||!laneBounds||laneBounds.width<=0)return;
  const rawStart=((event.clientX-laneBounds.left)/laneBounds.width*ARRANGEMENT_BEATS)-drag.grabOffsetBeats;
  const nextStart=Math.max(0,Math.min(ARRANGEMENT_BEATS-drag.duration,Math.round(rawStart/snap)*snap));
  const owner=project.tracks.find(item=>getTrackClips(item).some(clip=>clip.id===drag.clipId));
  const clip=owner&&getTrackClips(owner).find(item=>item.id===drag.clipId);
  if(!owner||owner.kind!=='instrument'||!clip)return;
  const candidate={start:nextStart,duration:clip.duration};
  const others=getTrackClips(target).filter(item=>item.id!==drag.clipId);
  if(target.id!==owner.id&&others.length>=MAX_CLIPS_PER_TRACK)return;
  if(others.some(other=>clipsOverlap(candidate,other)))return;
  const nextTracks=moveClipBetweenTracks(project.tracks,drag.clipId,target.id,nextStart);
  if(!nextTracks)return;
  drag.targetTrackId=target.id;
  setProject(p=>({...p,updatedAt:new Date().toISOString(),tracks:nextTracks}));
 }
 function endClipPointer(){
  const drag=arrangementDragRef.current;if(!drag)return;
  const changed=JSON.stringify(drag.beforeTracks)!==JSON.stringify(project.tracks);
  if(changed){arrangementUndoStack.current.push({tracks:drag.beforeTracks,selected:drag.beforeSelected,selectedClipId:drag.beforeClipId});if(arrangementUndoStack.current.length>100)arrangementUndoStack.current.shift();arrangementRedoStack.current=[];refreshArrangementHistory();}
  if(changed){setSelected(drag.targetTrackId);setSelectedClipId(drag.clipId);setSelectedNoteIds([]);}
  arrangementDragRef.current=null;
 }
 function refreshHistoryState(){setCanUndo(undoStack.current.length>0);setCanRedo(redoStack.current.length>0);}
 function pushUndo(trackId:string,notes:Track['notes'],clipId?:string){
  undoStack.current.push({trackId,clipId,notes:notes.map(note=>({...note}))});
  if(undoStack.current.length>100)undoStack.current.shift();
  redoStack.current=[];refreshHistoryState();
 }
 function update(next:Track,recordHistory=true,editClip=false){
  const previous=project.tracks.find(item=>item.id===next.id);
  const clip=editClip?previous?.clips?.find(item=>item.id===selectedClipId):undefined;
  const previousNotes=clip?.notes??previous?.notes??[];
  if(editClip&&recordHistory&&previous&&JSON.stringify(previousNotes)!==JSON.stringify(next.notes))pushUndo(next.id,previousNotes,clip?.id);
  setProject(p=>({...p,updatedAt:new Date().toISOString(),tracks:p.tracks.map(t=>{
   if(t.id!==next.id)return t;
   if(clip&&t.clips?.some(item=>item.id===clip.id))return {...t,...next,notes:t.notes,clips:t.clips.map(item=>item.id===clip.id?{...item,notes:next.notes}:item)};
   return next;
  })}));
 }
 function applyHistory(direction:'undo'|'redo'){
  const source=direction==='undo'?undoStack.current:redoStack.current;
  const destination=direction==='undo'?redoStack.current:undoStack.current;
  const entry=source.pop();
  if(!entry)return;
  const current=project.tracks.find(item=>item.id===entry.trackId);
  const currentNotes=current?.clips?.find(clip=>clip.id===entry.clipId)?.notes??current?.notes??[];
  if(current)destination.push({trackId:entry.trackId,clipId:entry.clipId,notes:currentNotes.map(note=>({...note}))});
  setProject(p=>({...p,updatedAt:new Date().toISOString(),tracks:p.tracks.map(item=>{
   if(item.id!==entry.trackId)return item;
   if(entry.clipId&&item.clips?.some(clip=>clip.id===entry.clipId))return {...item,clips:item.clips.map(clip=>clip.id===entry.clipId?{...clip,notes:entry.notes.map(note=>({...note}))}:clip)};
   return {...item,notes:entry.notes.map(note=>({...note}))};
  })}));
  setSelected(entry.trackId);setSelectedClipId(entry.clipId??'');setSelectedNoteIds(entry.notes.map(note=>note.id));
  refreshHistoryState();
 }
 function undo(){applyHistory('undo');}
 function redo(){applyHistory('redo');}
 function toggle(pitch:number,step:number){
  if(!track||track.kind!=='instrument')return;
  const old=track.notes.find(n=>n.pitch===pitch&&n.start===step);
  update({...track,notes:old?track.notes.filter(n=>n.id!==old.id):[...track.notes,{id:crypto.randomUUID(),pitch,start:step,duration:1,velocity:96}]},true,true);
 }
 function beatAtPointer(event:ReactPointerEvent<HTMLDivElement>){
  const bounds=event.currentTarget.getBoundingClientRect();
  return Math.max(0,Math.min(16,(event.clientX-bounds.left)/bounds.width*16));
 }
 function beginMarquee(event:ReactPointerEvent<HTMLDivElement>,pitch:number){
  if(!event.shiftKey||!track||track.kind!=='instrument')return;
  if((event.target as HTMLElement).closest('.midi-note'))return;
  event.preventDefault();
  event.stopPropagation();
  suppressCellClick.current=true;
  const beat=beatAtPointer(event);
  const next={startBeat:beat,endBeat:beat,startPitch:pitch,endPitch:pitch};
  marqueeRef.current=next;setMarquee(next);
  event.currentTarget.setPointerCapture(event.pointerId);
 }
 function moveMarquee(event:ReactPointerEvent<HTMLDivElement>,pitch:number){
  const current=marqueeRef.current;
  if(!current)return;
  const grid=event.currentTarget.closest('.piano-grid');
  const bounds=grid?.getBoundingClientRect();
  const currentPitch=bounds?Math.max(0,Math.min(127,pitchTop-Math.floor((event.clientY-bounds.top)/pianoRowHeight))):pitch;
  const next={...current,endBeat:beatAtPointer(event),endPitch:currentPitch};
  marqueeRef.current=next;setMarquee(next);
 }
 function finishMarquee(){
  const current=marqueeRef.current;
  if(!current||!track||track.kind!=='instrument')return;
  const lowBeat=Math.min(current.startBeat,current.endBeat);
  const highBeat=Math.max(current.startBeat,current.endBeat);
  const lowPitch=Math.min(current.startPitch,current.endPitch);
  const highPitch=Math.max(current.startPitch,current.endPitch);
  const selectedIds=track.notes.filter(note=>note.pitch>=lowPitch&&note.pitch<=highPitch&&note.start<highBeat&&note.start+note.duration>lowBeat).map(note=>note.id);
  setSelectedNoteIds(selectedIds);
  marqueeRef.current=null;setMarquee(null);
 }
 function handleCellClick(pitch:number,step:number){
  if(suppressCellClick.current){suppressCellClick.current=false;return;}
  toggle(pitch,step);
 }
 function beginNotePointer(event:ReactPointerEvent<HTMLDivElement>,noteId:string){
  if(!track||track.kind!=='instrument')return;
  event.stopPropagation();
  const cells=event.currentTarget.parentElement;
  const row=event.currentTarget.parentElement?.parentElement;
  const bounds=cells?.getBoundingClientRect();
  const noteBounds=event.currentTarget.getBoundingClientRect();
  if(!bounds||!row)return;
  const edge=event.clientX>=noteBounds.right-12;
  const additive=event.shiftKey||event.metaKey||event.ctrlKey;
  let ids:string[];
  if(additive){
   ids=selectedNoteIds.includes(noteId)?selectedNoteIds.filter(id=>id!==noteId):[...selectedNoteIds,noteId];
   setSelectedNoteIds(ids);
  }else if(selectedNoteIds.includes(noteId)){
   ids=selectedNoteIds;
  }else{
   ids=[noteId];setSelectedNoteIds(ids);
  }
  if(!ids.includes(noteId))return;
  if(edge){ids=[noteId];setSelectedNoteIds(ids);}
  event.preventDefault();
  event.currentTarget.setPointerCapture(event.pointerId);
  const notes=track.notes.filter(n=>ids.includes(n.id)).map(n=>({...n}));
  dragRef.current={mode:edge?'resize':'move',ids,startX:event.clientX,startY:event.clientY,laneWidth:bounds.width,notes,beforeNotes:track.notes.map(note=>({...note}))};
 }
 function moveNotePointer(event:ReactPointerEvent<HTMLDivElement>){
  const drag=dragRef.current;
  if(!drag||!track||track.kind!=='instrument')return;
  if(drag.mode==='resize'){
   const note=drag.notes.find(n=>n.id===drag.ids[0]);
   if(!note)return;
   const delta=(event.clientX-drag.startX)/drag.laneWidth*16;
   const duration=Math.max(snap,Math.min(16-note.start,Math.round((note.duration+delta)/snap)*snap));
   update({...track,notes:track.notes.map(n=>n.id===note.id?{...n,duration}:n)},false,true);
   return;
  }
  const beatDelta=Math.round(((event.clientX-drag.startX)/drag.laneWidth*16)/snap)*snap;
  const semitoneDelta=-Math.round((event.clientY-drag.startY)/pianoRowHeight);
  const originals=new Map(drag.notes.map(n=>[n.id,n]));
  update({...track,notes:track.notes.map(n=>{
   const original=originals.get(n.id);
   if(!original)return n;
   return {...n,start:Math.max(0,Math.min(16-original.duration,Math.round((original.start+beatDelta)/snap)*snap)),pitch:Math.max(0,Math.min(127,original.pitch+semitoneDelta))};
  })},false,true);
 }
 function endNotePointer(){
  const drag=dragRef.current;
  if(drag&&track&&track.kind==='instrument'){
   const changed=JSON.stringify(drag.notes)!==JSON.stringify(track.notes.filter(note=>drag.ids.includes(note.id)));
   if(changed)pushUndo(track.id,drag.beforeNotes,selectedClipId);
  }
  dragRef.current=null;
 }
 useEffect(()=>{
  function handleNoteKeys(event:KeyboardEvent){
   const target=event.target as HTMLElement|null;
   if(target&&(target.tagName==='INPUT'||target.tagName==='TEXTAREA'||target.tagName==='SELECT'||target.isContentEditable))return;
   if(event.metaKey||event.ctrlKey){
    const key=event.key.toLowerCase();
    if(key==='z'&&!event.shiftKey){undo();event.preventDefault();return;}
    if((key==='z'&&event.shiftKey)||key==='y'){redo();event.preventDefault();return;}
   }
   if(!track||track.kind!=='instrument'||selectedNoteIds.length===0)return;
   if(target&&(target.tagName==='INPUT'||target.tagName==='TEXTAREA'||target.tagName==='SELECT'||target.isContentEditable))return;
   const selectedNotes=track.notes.filter(n=>selectedNoteIds.includes(n.id));
   if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='c'){
    clipboardRef.current=selectedNotes.map(({pitch,start,duration,velocity})=>({pitch,start,duration,velocity}));
    event.preventDefault();return;
   }
   if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='v'&&clipboardRef.current.length){
    const base=Math.min(...clipboardRef.current.map(n=>n.start));
    const pasted=clipboardRef.current.map(n=>({...n,id:crypto.randomUUID(),start:Math.min(16-n.duration,Math.max(0,n.start-base+base+snap))}));
    update({...track,notes:[...track.notes,...pasted]},true,true);
    setSelectedNoteIds(pasted.map(n=>n.id));event.preventDefault();return;
   }
   if(event.key==='Delete'||event.key==='Backspace'){
    update({...track,notes:track.notes.filter(n=>!selectedNoteIds.includes(n.id))},true,true);
    setSelectedNoteIds([]);event.preventDefault();return;
   }
   if(event.key==='ArrowLeft'||event.key==='ArrowRight'||event.key==='ArrowUp'||event.key==='ArrowDown'){
    const beatDelta=event.key==='ArrowLeft'?-snap:event.key==='ArrowRight'?snap:0;
    const pitchDelta=event.key==='ArrowUp'?1:event.key==='ArrowDown'?-1:0;
    update({...track,notes:track.notes.map(n=>selectedNoteIds.includes(n.id)?{...n,start:Math.max(0,Math.min(16-n.duration,Math.round((n.start+beatDelta)/snap)*snap)),pitch:Math.max(0,Math.min(127,n.pitch+pitchDelta))}:n)},true,true);
    event.preventDefault();
   }
   if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='d'){
    const copies=selectedNotes.map(n=>({...n,id:crypto.randomUUID(),start:Math.min(16-n.duration,n.start+snap)}));
    update({...track,notes:[...track.notes,...copies]},true,true);setSelectedNoteIds(copies.map(n=>n.id));event.preventDefault();
   }
  }
  window.addEventListener('keydown',handleNoteKeys);
  return ()=>window.removeEventListener('keydown',handleNoteKeys);
 },[track,selectedNoteIds,snap,pianoRowHeight]);
 function updateVelocity(noteId:string,velocity:number){
  if(!track||track.kind!=='instrument')return;
  update({...track,notes:track.notes.map(note=>note.id===noteId?{...note,velocity}:note)},true,true);
 }
 function quantizeNotes(){
  if(!track||track.kind!=='instrument'||track.notes.length===0)return;
  const quantum=snap;
  update({...track,notes:track.notes.map(note=>({...note,
   start:Math.max(0,Math.round(note.start/quantum)*quantum),
   duration:Math.max(quantum,Math.round(note.duration/quantum)*quantum)
  })).sort((a,b)=>a.start-b.start||a.pitch-b.pitch)},true,true);
 }
 function importFile(file?:File){
  if(!file)return;
  const url=URL.createObjectURL(file);setAudioUrl(url);setAudioName(file.name);setPlaying(false);
  setProject(p=>({...p,tracks:[...p.tracks.filter(t=>t.id!=='imported-audio'),{id:'imported-audio',name:file.name,kind:'audio',color:'#e6a56c',muted:false,volume:0.8,pan:0,solo:false,notes:[],audioUrl:file.name}]}));
 }
 async function openProject(file?:File){
  if(!file)return;
  try{
   const loaded=parseProjectJson(await file.text());
   undoStack.current=[];redoStack.current=[];refreshHistoryState();
   arrangementUndoStack.current=[];arrangementRedoStack.current=[];refreshArrangementHistory();
   setProject(loaded);
   setSelected(loaded.tracks.find(t=>t.kind==='instrument')?.id??loaded.tracks[0]?.id??'');
   setSelectedClipId(loaded.tracks.find(t=>t.kind==='instrument')?.clips?.[0]?.id??'');
   setSelectedNoteIds([]);
   setAudioUrl('');setAudioName('');setPlaying(false);
   if(audio.current)audio.current.pause();
  }catch(error){window.alert(error instanceof Error?error.message:'Unable to open project file.');}
 }
 function updateMasterVolume(value:number){
  const volume=Math.max(0,Math.min(1,value));
  setProject(p=>({...p,masterVolume:volume,updatedAt:new Date().toISOString()}));
  if(realtimePlaying)void invoke('update_realtime_master_volume',{volume}).catch(error=>console.warn('SONORA master volume update failed:',error));
 }
 async function playRealtime(){
  if(!project.tracks.some(t=>t.kind==='instrument'&&expandTrackNotes(t).length>0))return;
  try{
   const device=await invoke<string>('start_realtime_preview',{request:{
    bpm:project.bpm,durationBeats:ARRANGEMENT_BEATS,masterVolume:project.masterVolume,
    tracks:project.tracks.filter(t=>t.kind==='instrument').map(t=>({
     volume:t.volume,pan:t.pan,muted:t.muted,solo:t.solo,
     volumeAutomation:(t.automation?.volume??[]).map(point=>({beat:point.beat,value:point.value,interpolation:point.interpolation??'linear'})),
     panAutomation:(t.automation?.pan??[]).map(point=>({beat:point.beat,value:point.value,interpolation:point.interpolation??'linear'})),
     notes:expandTrackNotes(t).map(n=>({pitch:n.pitch,start:n.start,duration:n.duration,velocity:n.velocity}))
    }))
   }});
   setAudioDevice(device);setRealtimePlaying(true);setRealtimePaused(false);setMasterPeak(0);setMasterRms(0);setPlayhead(0);setRecordingTrackId(project.tracks.find(item=>item.id===selected&&item.kind==='instrument')?.id??project.tracks.find(item=>item.kind==='instrument')?.id??null);setTouchActive(false);setLatchActive(false);recordingUndoStarted.current=false;setLoopEnabled(false);setLoopStartBeat(0);setLoopEndBeat(ARRANGEMENT_BEATS);setMetronomeEnabled(false);
  }catch(error){window.alert(error instanceof Error?error.message:'Real-time audio is available in the SONORA desktop application.');}
 }
 async function pauseRealtime(){
  try{await invoke('pause_realtime_preview');setRealtimePaused(true);}
  catch(error){window.alert(error instanceof Error?error.message:'Could not pause audio playback.');}
 }
 async function resumeRealtime(){
  try{await invoke('resume_realtime_preview');setRealtimePaused(false);}
  catch(error){window.alert(error instanceof Error?error.message:'Could not resume audio playback.');}
 }
 async function toggleLoop(){
  const next=!loopEnabled;
  try{await invoke('set_realtime_loop',{enabled:next,startBeats:loopStartBeat,endBeats:loopEndBeat});setLoopEnabled(next);}
  catch(error){window.alert(error instanceof Error?error.message:'Could not update loop playback.');}
 }
 async function updateLoopRange(start:number,end:number){
  const safeStart=Math.max(0,Math.min(ARRANGEMENT_BEATS-snap,start));
  const safeEnd=Math.max(safeStart+snap,Math.min(ARRANGEMENT_BEATS,end));
  setLoopStartBeat(safeStart);setLoopEndBeat(safeEnd);
  if(realtimePlaying&&loopEnabled){
   try{await invoke('set_realtime_loop',{enabled:true,startBeats:safeStart,endBeats:safeEnd});}
   catch(error){window.alert(error instanceof Error?error.message:'Could not update loop region.');}
  }
 }
 async function toggleMetronome(){
  const next=!metronomeEnabled;
  try{await invoke('set_realtime_metronome',{enabled:next});setMetronomeEnabled(next);}
  catch(error){window.alert(error instanceof Error?error.message:'Could not update metronome.');}
 }
 async function seekRealtime(position:number){
  setPlayhead(position);
  if(!realtimePlaying)return;
  try{await invoke('seek_realtime_preview',{positionBeats:position});}
  catch(error){window.alert(error instanceof Error?error.message:'Could not seek audio playback.');}
 }
 async function stopRealtime(){
  try{await invoke('stop_realtime_preview');setRealtimePlaying(false);setRealtimePaused(false);setMasterPeak(0);setTouchActive(false);setLatchActive(false);recordingTrackId&&setRecordingTrackId(null);recordingUndoStarted.current=false;setPlayhead(0);setLoopEnabled(false);setLoopStartBeat(0);setLoopEndBeat(ARRANGEMENT_BEATS);setMetronomeEnabled(false);}
  catch(error){window.alert(error instanceof Error?error.message:'Could not stop audio playback.');}
 }
 async function renderPreview(){
  if(!project.tracks.some(t=>t.kind==='instrument'))return;
  setRendering(true);
  try{
   const bytes=await invoke<number[]>('render_midi_preview',{request:{
    bpm:project.bpm,durationBeats:ARRANGEMENT_BEATS,masterVolume:project.masterVolume,
    tracks:project.tracks.filter(t=>t.kind==='instrument').map(t=>({
     volume:t.volume,pan:t.pan,muted:t.muted,solo:t.solo,
     volumeAutomation:(t.automation?.volume??[]).map(point=>({beat:point.beat,value:point.value})),
     panAutomation:(t.automation?.pan??[]).map(point=>({beat:point.beat,value:point.value})),
     notes:expandTrackNotes(t).map(n=>({pitch:n.pitch,start:n.start,duration:n.duration,velocity:n.velocity}))
    }))
   }});
   const buffer=new ArrayBuffer(bytes.length);
   new Uint8Array(buffer).set(bytes);
   const url=URL.createObjectURL(new Blob([buffer],{type:'audio/wav'}));
   setAudioUrl(url);setAudioName('SONORA MIDI preview.wav');setPlaying(false);
  }catch(error){
   window.alert(error instanceof Error?error.message:'MIDI rendering is available in the SONORA desktop application.');
  }finally{setRendering(false);}
 }
 return <main className="shell">
  <aside className="sidebar"><div className="brand"><b className="brand-mark">S</b><div>SONORA<span>STUDIO</span></div></div><div className="side-label">WORKSPACE</div><button className="nav-item active">▦ <span>Studio</span></button><button className="nav-item" onClick={()=>downloadProject(project)}>↧ <span>Save project</span></button><button className="nav-item" onClick={()=>projectFile.current?.click()}>↥ <span>Open project</span></button><div className="sidebar-bottom"><i className="status-dot"/> Local session <span className="version">v0.2</span></div></aside>
  <input ref={projectFile} type="file" accept=".json,.sonora.json,application/json" hidden onChange={e=>{void openProject(e.target.files?.[0]);e.currentTarget.value='';}}/>
  <section className="workspace"><header className="topbar"><div className="crumb">Workspace <span>/</span> <strong>Studio</strong></div><div className="top-actions"><span className="saved"><i/> Local project</span><button className="button ghost" onClick={()=>projectFile.current?.click()}>Open project</button><button className="button ghost" onClick={()=>downloadProject(project)}>Save project</button><button className="button primary" onClick={()=>{const bytes=encodeMidi(project);const buffer=new ArrayBuffer(bytes.byteLength);new Uint8Array(buffer).set(bytes);downloadBlob(new Blob([buffer],{type:'audio/midi'}),'sonora-session.mid');}}>Export MIDI ↗</button></div></header>
   <div className="content"><section className="hero"><div><div className="eyebrow">MUSIC WORKSPACE <span>•</span> EARLY ACCESS</div><h1>Make room for <em>sound.</em></h1><p>A focused workspace for composing, arranging and developing ideas.</p></div><div className="hero-orb"><div className="orb-core"/><div className="orb-ring ring-one"/><div className="orb-ring ring-two"/></div></section>
   <section className="transport panel"><div className="transport-left"><button className="play-button" disabled={!audioUrl} onClick={()=>{if(!audio.current)return;if(playing)audio.current.pause();else void audio.current.play().catch(()=>setPlaying(false));}}>{playing?'Ⅱ':'▶'}</button><div className="transport-meta"><strong>{project.name}</strong><span>{realtimePlaying?'Live output · '+audioDevice:(audioName||'No audio imported')}</span></div></div><div className="tempo"><label>BPM</label><input type="number" min="40" max="240" value={project.bpm} onChange={e=>setProject(p=>({...p,updatedAt:new Date().toISOString(),bpm:Math.max(40,Math.min(240,Number(e.target.value)||120))}))}/></div><label className="button ghost import-button">＋ Import audio<input type="file" accept="audio/*" onChange={e=>{importFile(e.target.files?.[0]);e.currentTarget.value='';}}/></label><button className="button ghost" disabled={realtimePlaying||!project.tracks.some(t=>t.kind==='instrument'&&expandTrackNotes(t).length>0)} onClick={()=>void playRealtime()}>Play MIDI</button><button className="button ghost" disabled={!realtimePlaying} onClick={()=>void (realtimePaused?resumeRealtime():pauseRealtime())}>{realtimePaused?'Resume':'Pause'}</button><button className={'button ghost '+(loopEnabled?'active':'')} disabled={!realtimePlaying} aria-pressed={loopEnabled} onClick={()=>void toggleLoop()}>Loop</button><button className={'button ghost '+(metronomeEnabled?'active':'')} disabled={!realtimePlaying} aria-pressed={metronomeEnabled} onClick={()=>void toggleMetronome()}>Metronome</button><button className="button ghost" disabled={!realtimePlaying} onClick={()=>void stopRealtime()}>Stop</button><button className="button ghost" disabled={!project.tracks.some(t=>t.kind==='instrument')||rendering} onClick={()=>void renderPreview()}>{rendering?'Rendering…':'Render session'}</button></section>
   {realtimePlaying&&<div className="transport-progress panel"><label htmlFor="sonora-playhead">POSITION <b>{playhead.toFixed(1)} / {ARRANGEMENT_BEATS} beats</b></label><input id="sonora-playhead" aria-label="Playback position in beats" type="range" min="0" max={ARRANGEMENT_BEATS} step="0.1" value={playhead} onChange={e=>void seekRealtime(Number(e.target.value))}/><span className="loop-readout">LOOP {loopStartBeat.toFixed(2)}–{loopEndBeat.toFixed(2)} beats</span></div>}
   {audioUrl&&<audio ref={audio} src={audioUrl} controls className="audio-player" onPlay={()=>setPlaying(true)} onEnded={()=>setPlaying(false)} onPause={()=>setPlaying(false)}/>}
   <div className="section-heading"><div><span className="eyebrow">ARRANGEMENT</span><h2>Session overview</h2></div><span className="muted">{project.tracks.length} tracks · {count} notes</span></div>
   <section className="arrangement panel"><div className="arrangement-scroll" onPointerMove={moveClipPointer} onPointerUp={endClipPointer} onPointerCancel={endClipPointer}><div className="arrangement-canvas" style={{width:(arrangementZoom*100)+'%'}}><div className="timeline"><span>TRACK</span>{Array.from({length:8},(_,i)=><span key={i}>{String(i+1).padStart(2,'0')}</span>)}</div>{project.tracks.map(t=><div key={t.id} role="group" data-track-id={t.id} className={'track-row '+(selected===t.id?'selected':'')}><button type="button" className="track-select" onClick={()=>{setSelected(t.id);setSelectedClipId(t.clips?.[0]?.id??'');}}><span className="track-name"><i style={{background:t.color}}/>{t.name}<small>{t.kind.toUpperCase()}</small></span></button><span className="track-clips">{t.kind==='audio'?<span className="audio-clip">Imported audio · preview</span>:<><span className="section-overlay" aria-hidden="true" style={{left:(sectionStart/ARRANGEMENT_BEATS*100)+'%',width:((sectionEnd-sectionStart)/ARRANGEMENT_BEATS*100)+'%'}}/>{getTrackClips(t).map(clip=><i key={clip.id} role="button" tabIndex={0} aria-label={clip.name+' · beat '+clip.start+' · '+clip.duration+' beats. Drag horizontally to move in time or vertically to another instrument track; drag right edge to resize.'} className={'arrangement-clip '+(clip.id===selectedClipId&&selected===t.id?'clip-selected':'')} title={clip.name+' · beat '+clip.start+' · '+clip.duration+' beats'} style={{left:(clip.start/32*100)+'%',width:(clip.duration/32*100)+'%',background:t.color,opacity:.82}} onClick={event=>event.stopPropagation()} onPointerDown={event=>beginClipPointer(event,t.id,clip.id)} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();event.stopPropagation();setSelected(t.id);setSelectedClipId(clip.id);}}}/>)}</>}</span></div>)}</div></div><div className="arrangement-foot">Clips contain independent MIDI notes. Drag horizontally to move in time or vertically to another instrument track; drag the right edge to resize. Clips snap to the selected grid and cannot overlap within a track. Up to 64 clips fit on the 32-beat timeline.</div></section>
   <section className="clip-toolbar panel">{track?.kind==='instrument'?<select className="clip-select" aria-label="Selected arrangement clip" value={selectedClipId} onChange={e=>setSelectedClipId(e.target.value)}>{getTrackClips(track).map(clip=><option key={clip.id} value={clip.id}>{clip.name} · beat {clip.start}</option>)}</select>:<span className="clip-selection">Select an instrument track</span>}<button className="button ghost" disabled={track?.kind!=='instrument'||getTrackClips(track).length>=MAX_CLIPS_PER_TRACK} onClick={addClip}>＋ Add clip</button><button className="button ghost" disabled={track?.kind!=='instrument'||getTrackClips(track).length>=MAX_CLIPS_PER_TRACK} onClick={duplicateClip}>Duplicate clip</button><button className="button ghost" disabled={track?.kind!=='instrument'||getTrackClips(track).length<=1} onClick={moveClip}>Move clip to first free slot</button><button className="button ghost" disabled={track?.kind!=='instrument'||getTrackClips(track).length<=1} onClick={removeClip}>Remove clip</button><button className="button ghost" disabled={!canUndoArrangement} onClick={undoArrangement} title="Undo arrangement change">Undo arrangement</button><button className="button ghost" disabled={!canRedoArrangement} onClick={redoArrangement} title="Redo arrangement change">Redo arrangement</button><label className="arrangement-zoom">TIMELINE <input aria-label="Arrangement horizontal zoom" type="range" min="1" max="3" step="0.25" value={arrangementZoom} onChange={e=>setArrangementZoom(Number(e.target.value))}/><b>{arrangementZoom.toFixed(2)}×</b></label><div className="loop-range"><label>LOOP START <input aria-label="Loop start beat" type="number" min="0" max={ARRANGEMENT_BEATS-snap} step={snap} value={loopStartBeat} onChange={e=>void updateLoopRange(Number(e.target.value),loopEndBeat)}/></label><label>LOOP END <input aria-label="Loop end beat" type="number" min={snap} max={ARRANGEMENT_BEATS} step={snap} value={loopEndBeat} onChange={e=>void updateLoopRange(loopStartBeat,Number(e.target.value))}/></label></div></section>
   <section className="section-toolbar panel"><div className="section-range"><label>SECTION START <input aria-label="Section start beat" type="number" min="0" max={ARRANGEMENT_BEATS-snap} step={snap} value={sectionStart} onChange={e=>setSectionStart(Math.max(0,Math.min(ARRANGEMENT_BEATS-snap,Number(e.target.value)||0)))}/></label><label>SECTION END <input aria-label="Section end beat" type="number" min={snap} max={ARRANGEMENT_BEATS} step={snap} value={sectionEnd} onChange={e=>setSectionEnd(Math.max(sectionStart+snap,Math.min(ARRANGEMENT_BEATS,Number(e.target.value)||sectionStart+snap)))}/></label><span className="muted">{Math.max(0,sectionEnd-sectionStart).toFixed(2)} beats selected</span></div><label className="section-destination">DESTINATION START <input aria-label="Section destination start beat" type="number" min="0" max={ARRANGEMENT_BEATS-(sectionEnd-sectionStart)} step={snap} value={sectionDestinationStart} onChange={e=>setSectionDestinationStart(Math.max(0,Math.min(ARRANGEMENT_BEATS-(sectionEnd-sectionStart),Number(e.target.value)||0)))}/></label><button className="button ghost" disabled={sectionEnd<=sectionStart||sectionDestinationStart+(sectionEnd-sectionStart)>ARRANGEMENT_BEATS} onClick={moveSection}>Move section →</button><label className="section-destination">NEW SECTION END <input aria-label="Stretched section end beat" type="number" min={sectionStart+snap} max={ARRANGEMENT_BEATS} step={snap} value={sectionNewEnd} onChange={e=>setSectionNewEnd(Math.max(sectionStart+snap,Math.min(ARRANGEMENT_BEATS,Number(e.target.value)||sectionStart+snap)))}/></label><button className="button ghost" disabled={sectionEnd<=sectionStart||sectionNewEnd<=sectionStart||sectionNewEnd>ARRANGEMENT_BEATS} onClick={stretchSection}>Stretch / compress section</button><button className="button ghost" disabled={sectionEnd<=sectionStart||sectionEnd+(sectionEnd-sectionStart)>ARRANGEMENT_BEATS} onClick={duplicateSection}>Duplicate section →</button><button className="button ghost" disabled={sectionEnd<=sectionStart} onClick={()=>void loopSelectedSection()}>Loop selected section</button></section>
   <div className="section-heading mixer-heading"><div><span className="eyebrow">CHANNEL STRIP</span><h2>Track mixer</h2></div><span className="muted">Volume · pan · mute · solo</span></div>
   <section className="master-bus panel">
    <div className="master-bus-title"><span className="eyebrow">OUTPUT STAGE</span><strong>MASTER</strong></div>
    <label className="master-volume-control"><span>MASTER VOLUME <b>{Math.round(project.masterVolume*100)}%</b></span><input aria-label="Master output volume" type="range" min="0" max="1" step="0.01" value={project.masterVolume} onChange={e=>updateMasterVolume(Number(e.target.value))}/></label>
    <div className="master-meter" role="meter" aria-label="Master peak level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100,Math.round(masterPeak*100))}><span>PEAK</span><div className="master-meter-track"><i className={masterPeak>1?'clipping':''} style={{width:Math.min(100,masterPeak*100)+'%'}}/></div><b className={masterPeak>1?'clipping':''}>{Math.round(masterPeak*100)}%</b></div>
    <div className="master-rms"><span>RMS</span><b>{Math.round(masterRms*100)}%</b></div><small>Peak and RMS are measured before the output safety saturation stage. Red indicates signal above 0 dBFS.</small>
   </section>
   <section className="mixer panel">{project.tracks.map(t=><div className="mixer-row" key={t.id}>
    <div className="mixer-track"><i style={{background:t.color}}/><strong>{t.name}</strong><small>{t.kind.toUpperCase()}</small></div>
    <label className="mixer-control"><span>VOL <b>{Math.round(t.volume*100)}%</b></span><input aria-label={t.name+' volume'} type="range" min="0" max="1" step="0.01" value={t.volume} onPointerDown={()=>{setRecordingTrackId(t.id);if(automationMode==='touch')setTouchActive(true);if(automationMode==='latch')setLatchActive(true);}} onPointerUp={()=>setTouchActive(false)} onPointerCancel={()=>setTouchActive(false)} onChange={e=>handleMixerChange(t,'volume',Number(e.target.value))}/></label>
    <label className="mixer-control pan-control"><span>PAN <b>{t.pan===0?'C':t.pan<0?'L '+Math.round(-t.pan*100):'R '+Math.round(t.pan*100)}</b></span><input aria-label={t.name+' pan'} type="range" min="-1" max="1" step="0.01" value={t.pan} onPointerDown={()=>{setRecordingTrackId(t.id);if(automationMode==='touch')setTouchActive(true);if(automationMode==='latch')setLatchActive(true);}} onPointerUp={()=>setTouchActive(false)} onPointerCancel={()=>setTouchActive(false)} onChange={e=>handleMixerChange(t,'pan',Number(e.target.value))}/></label>
    <button className={'mixer-toggle '+(t.muted?'engaged':'')} aria-label={t.name+' mute'} aria-pressed={t.muted} onClick={()=>{const next={...t,muted:!t.muted};update(next);if(realtimePlaying&&t.kind==='instrument'){const trackIndex=project.tracks.filter(item=>item.kind==='instrument').findIndex(item=>item.id===t.id);if(trackIndex>=0)void invoke('update_realtime_track_mix',{trackIndex,volume:next.volume,pan:next.pan,muted:next.muted,solo:next.solo}).catch(error=>console.warn('SONORA live mute update failed:',error));}}}>M</button>
    <button className={'mixer-toggle '+(t.solo?'engaged':'')} aria-label={t.name+' solo'} aria-pressed={t.solo} onClick={()=>{const next={...t,solo:!t.solo};update(next);if(realtimePlaying&&t.kind==='instrument'){const trackIndex=project.tracks.filter(item=>item.kind==='instrument').findIndex(item=>item.id===t.id);if(trackIndex>=0)void invoke('update_realtime_track_mix',{trackIndex,volume:next.volume,pan:next.pan,muted:next.muted,solo:next.solo}).catch(error=>console.warn('SONORA live solo update failed:',error));}}}>S</button>
   </div>)}</section>
   <section className="automation-panel panel">
    <div className="automation-header"><div><span className="eyebrow">TRACK AUTOMATION</span><h2>{baseTrack?.name??'Select a track'} · {automationParameter.toUpperCase()}</h2></div><label>MODE <select aria-label="Automation recording mode" value={automationMode} onChange={e=>{setAutomationMode(e.target.value as typeof automationMode);setTouchActive(false);setLatchActive(false);recordingUndoStarted.current=false;}}><option value="read">Read</option><option value="write">Write</option><option value="touch">Touch</option><option value="latch">Latch</option></select></label><label>PARAMETER <select aria-label="Automation parameter" value={automationParameter} onChange={e=>setAutomationParameter(e.target.value as AutomationParameter)}><option value="volume">Volume</option><option value="pan">Pan</option></select></label></div>
    {baseTrack?.kind==='instrument'&&<><div className="automation-graph" role="application" aria-label="Automation lane. Click to add points and drag points to edit." onPointerDown={beginAutomationPointer} onPointerMove={moveAutomationPointer} onPointerUp={endAutomationPointer} onPointerCancel={endAutomationPointer}>
     <div className="automation-gridline grid-quarter"/><div className="automation-gridline grid-half"/><div className="automation-gridline grid-three-quarter"/>
     <svg className="automation-svg" viewBox="0 0 1000 120" preserveAspectRatio="none" aria-hidden="true"><polyline points={(baseTrack.automation?.[automationParameter]??[]).flatMap((point,index)=>{const x=point.beat/ARRANGEMENT_BEATS*1000;const y=automationY(point.value)*1.2;if(index===0)return [x+','+y];const previous=(baseTrack.automation?.[automationParameter]??[])[index-1];const previousY=automationY(previous.value)*1.2;return previous.interpolation==='step'?[x+','+previousY,x+','+y]:[x+','+y];}).join(' ')} fill="none" stroke="#c2a5ff" strokeWidth="2.5" vectorEffect="non-scaling-stroke"/></svg>
     {(baseTrack.automation?.[automationParameter]??[]).map(point=><button type="button" key={point.id} data-automation-point={point.id} className="automation-point" aria-label={'Automation point at beat '+point.beat.toFixed(2)+', value '+point.value.toFixed(2)} title={'Beat '+point.beat.toFixed(2)+' · '+point.value.toFixed(2)} style={{left:(point.beat/ARRANGEMENT_BEATS*100)+'%',top:automationY(point.value)+'%'}}/>)}
    </div><div className="automation-axis"><span>BAR 1 · 0</span><span>BAR 3 · 8</span><span>BAR 5 · 16</span><span>BAR 7 · 24</span><span>BAR 9 · 32</span></div>
    <p className="automation-status">{automationMode.toUpperCase()} · {realtimePlaying?(realtimePaused?'Playback paused; automation recording is suspended.':automationMode==='read'?'Playback active; automation is read-only.':'Recording at the playhead. Changes are streamed to the active audio engine while playback continues.'):'Start MIDI playback to record automation from the mixer.'}</p><div className="automation-points">{(baseTrack.automation?.[automationParameter]??[]).length? (baseTrack.automation?.[automationParameter]??[]).map(point=><div className="automation-point-row" key={point.id}><label>BEAT <input type="number" min="0" max="32" step="0.125" value={point.beat} onChange={e=>{const value=Math.max(0,Math.min(32,Number(e.target.value)));const points=baseTrack.automation?.[automationParameter]??[];setAutomationPoints(baseTrack.id,automationParameter,points.map(item=>item.id===point.id?{...item,beat:value}:item),true);}}/></label><label>VALUE <input type="number" min={automationParameter==='volume'?0:-1} max="1" step="0.01" value={point.value} onChange={e=>{const value=Math.max(automationParameter==='volume'?0:-1,Math.min(1,Number(e.target.value)));const points=baseTrack.automation?.[automationParameter]??[];setAutomationPoints(baseTrack.id,automationParameter,points.map(item=>item.id===point.id?{...item,value}:item),true);}}/></label><label>CURVE <select aria-label="Point interpolation" value={point.interpolation??'linear'} onChange={e=>{const interpolation=e.target.value as 'linear'|'step';const points=baseTrack.automation?.[automationParameter]??[];setAutomationPoints(baseTrack.id,automationParameter,points.map(item=>item.id===point.id?{...item,interpolation}:item),true);}}><option value="linear">Linear</option><option value="step">Step</option></select></label><button className="button ghost" onClick={()=>removeAutomationPoint(point.id)}>Remove</button></div>):<p className="hint">Click the lane to add automation points. Drag points to shape the curve. Values interpolate linearly between points; before the first point, the mixer value is used.</p>}</div></>}{baseTrack?.kind==='audio'&&<p className="hint">Automation is currently available for MIDI instrument tracks. Imported audio-track automation will be connected when integrated audio clip playback is implemented.</p>}
   </section>
   <div className="section-heading piano-heading"><div><span className="eyebrow">NOTE EDITOR</span><h2>Piano roll <span className="subtle">/ {track?.name??'No track selected'}</span></h2></div><span className="muted">{activeClip?.name??'No clip selected'} · independent MIDI clip</span></div>
   <section className="piano-tools panel"><label>GRID <select aria-label="MIDI quantization grid" value={snap} onChange={e=>setSnap(Number(e.target.value))}><option value={1}>1/4 · quarter</option><option value={0.5}>1/8 · eighth</option><option value={0.25}>1/16 · sixteenth</option><option value={0.125}>1/32 · thirty-second</option></select></label><button className="button ghost" disabled={!canUndo} onClick={undo} title="Undo (Ctrl/Cmd+Z)">Undo</button><button className="button ghost" disabled={!canRedo} onClick={redo} title="Redo (Ctrl/Cmd+Shift+Z)">Redo</button><button className="button ghost" disabled={track?.kind!=='instrument'||!track.notes.length} onClick={quantizeNotes}>Quantize notes</button><label>TIME ZOOM <input aria-label="Horizontal piano roll zoom" type="range" min="1" max="3" step="0.25" value={horizontalZoom} onChange={e=>setHorizontalZoom(Number(e.target.value))}/><b>{horizontalZoom.toFixed(2)}×</b></label><label>NOTE ZOOM <input aria-label="Vertical piano roll zoom" type="range" min="0.8" max="1.8" step="0.1" value={verticalZoom} onChange={e=>setVerticalZoom(Number(e.target.value))}/><b>{verticalZoom.toFixed(1)}×</b></label><label>TOP NOTE <select aria-label="Top visible MIDI note" value={pitchTop} onChange={e=>setPitchTop(Number(e.target.value))}><option value={96}>C7</option><option value={84}>C6</option><option value={72}>C5</option><option value={60}>C4</option><option value={48}>C3</option></select></label></section><section className="piano-tools panel range-tools"><label>TIME RANGE <input aria-label="Selection start beat" type="number" min="0" max="15.875" step={snap} value={rangeStart} onChange={e=>setRangeStart(Math.max(0,Math.min(16,Number(e.target.value))))}/><span>to</span><input aria-label="Selection end beat" type="number" min="0.125" max="16" step={snap} value={rangeEnd} onChange={e=>setRangeEnd(Math.max(0,Math.min(16,Number(e.target.value))))}/></label><button className="button ghost" disabled={track?.kind!=='instrument'||!track.notes.length||rangeEnd<=rangeStart} onClick={()=>setSelectedNoteIds(track.notes.filter(n=>n.start<rangeEnd&&n.start+n.duration>rangeStart).map(n=>n.id))}>Select notes in range</button><button className="button ghost" onClick={()=>setSelectedNoteIds([])}>Clear selection</button><span className="muted">Select every note overlapping the beat interval</span></section>
   <section className="piano panel"><div className="piano-scroll">{track?<div className="piano-grid" style={{width:(horizontalZoom*100)+"%"}}>{visiblePitches.map(pitch=><div className="piano-row" key={pitch} style={{height:pianoRowHeight+"px"}}><span className="key-label">{noteName(pitch)}</span><div className="piano-cells" style={{height:pianoRowHeight+"px"}} onPointerDown={event=>beginMarquee(event,pitch)} onPointerMove={event=>moveMarquee(event,pitch)} onPointerUp={finishMarquee} onPointerCancel={finishMarquee}>{marquee&&pitch>=Math.min(marquee.startPitch,marquee.endPitch)&&pitch<=Math.max(marquee.startPitch,marquee.endPitch)&&<div className="marquee-selection" style={{left:(Math.min(marquee.startBeat,marquee.endBeat)/16*100)+"%",width:(Math.abs(marquee.endBeat-marquee.startBeat)/16*100)+"%"}}/>}{Array.from({length:16},(_,step)=><button key={step} aria-label={'Add '+noteName(pitch)+' at beat '+(step+1)} disabled={track.kind!=='instrument'} className={'step '+(step%4===0?' bar':'')} onClick={()=>handleCellClick(pitch,step)}/>)}{track.notes.filter(note=>note.pitch===pitch).map(note=><div key={note.id} role="button" tabIndex={0} aria-label={noteName(note.pitch)+' note, start '+note.start+', duration '+note.duration+'. Drag right edge to resize.'} className={'midi-note '+(selectedNoteIds.includes(note.id)?'selected':'')} style={{left:(note.start/16*100)+'%',width:(Math.max(0.125,note.duration)/16*100)+'%'}} onPointerDown={event=>beginNotePointer(event,note.id)} onPointerMove={moveNotePointer} onPointerUp={endNotePointer} onPointerCancel={endNotePointer} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();setSelectedNoteIds([note.id]);}}}><span>{note.velocity}</span></div>)}</div></div>)}</div>:<p className="hint">This project has no tracks yet.</p>}{track?.kind!=='instrument'&&<p className="hint">Choose an instrument track to edit MIDI notes.</p>}</div><p className="piano-help">Edit the selected clip independently. Use time and note zoom to inspect detail. Shift-click notes to multi-select or Shift-drag across the grid to marquee-select notes by time and pitch. Use the time-range selector for beat-based selection. Drag notes to move them; drag the right edge to resize. Undo/Redo: Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z; copy/paste: Ctrl/Cmd+C and Ctrl/Cmd+V; duplicate: Ctrl/Cmd+D; arrows move by grid/semitone; Delete removes selection.</p></section>
   {track?.kind==='instrument'&&<><div className="section-heading velocity-heading"><div><span className="eyebrow">MIDI DYNAMICS</span><h2>Velocity lane</h2></div><span className="muted">{track.notes.length} notes · velocity 1–127</span></div><section className="velocity-lane panel">{track.notes.length? [...track.notes].sort((a,b)=>a.start-b.start||a.pitch-b.pitch).map(note=><label className="velocity-row" key={note.id}><span>{noteName(note.pitch)} <small>{note.start.toFixed(3)} beat</small></span><input aria-label={noteName(note.pitch)+' velocity'} type="range" min="1" max="127" value={note.velocity} onChange={e=>updateVelocity(note.id,Number(e.target.value))}/><b>{note.velocity}</b></label>):<p className="hint">Add notes in the piano roll to edit their velocity.</p>}</section></>}
   <footer className="footer-note">Project JSON can be saved and reopened. Audio previews are session-local and are not embedded in project files.</footer></div></section></main>;
}
