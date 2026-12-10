import { state } from '../store.js';
import { h,button,pageHeader,modal,field,input,textarea,select,toast,errorMessage,formatDate,emptyState } from '../ui.js';
import { call,pages } from './api.js';
import { uploadFile } from '../api.js';
import { dataTable,actionMenu,displayValue,statusDot,confirmDialog,scope } from './components.js';
import { mediaEditor,openMedia } from './media.js';
const labels={draft:'Brouillon',active:'Actif',completed:'Terminé',cancelled:'Annulé'};
async function fieldControl(area,meta,value){
 let control,read;
 if(meta.type==='choice')control=select(value||'',[{value:'',label:'Choisir…'},...(meta.options||[]).map(value=>({value,label:value}))]);
 else if(meta.type==='number')control=input(value??'',{type:'number',step:'any',min:meta.min,max:meta.max});
 else if(meta.type==='longText')control=textarea(value||'',{rows:4,maxLength:20000});
 else if(['text','date','email','url'].includes(meta.type))control=input(value||'',{type:meta.type==='text'?'text':meta.type,maxLength:2000});
 else if(meta.type==='file'){
  const id=input(value||'',{readonly:true,placeholder:'Aucun fichier joint'}),picker=input('',{type:'file'});picker.hidden=true;
  const name=h('span',{class:'muted',text:value?'Justificatif enregistré':'Choisir un fichier dans tous les formats'});picker.addEventListener('change',async()=>{const file=picker.files?.[0];if(!file)return;try{name.textContent='Import en cours…';const upload=await uploadFile(file,'workflowAttachment',state.user.id);id.value=upload.id;name.textContent=file.name;}catch(e){name.textContent=errorMessage(e);}});
  return{node:field(meta.title,h('div',{class:'stack'},name,id,picker,h('div',{class:'sq-viewer-toolbar'},button('Importer',{iconName:'upload',onClick:()=>picker.click()}),button('Aperçu',{iconName:'Show',onClick:()=>id.value?openMedia({fileID:id.value,name:name.textContent}):null}),button('Retirer',{iconName:'trash',onClick:()=>{id.value='';name.textContent='Aucun fichier joint';}})))),read:()=>{if(meta.required&&!id.value)throw new Error(meta.title+' : joignez un fichier.');return id.value||undefined;}};
 }else{
  const choices=await pages('/v1/workflows/dossiers/'+area+'/references?kind='+meta.type);if(value&&!choices.some(r=>r.id===value))choices.push({id:value,title:'Référence actuelle — conservée'});control=select(value||'',[{value:'',label:'Choisir…'},...choices.map(r=>({value:r.id,label:r.title||r.id}))]);
 }
 control.required=!!meta.required;return{node:field(meta.title+(meta.required?' *':''),control),read:()=>{if(!control.reportValidity())throw new Error('Vérifiez « '+meta.title+' ».');return control.value===''?undefined:meta.type==='number'?Number(control.value):control.value;}};
}
export async function editDossier(area,definition,record,onSaved=async()=>{}){
 const actor=scope(),id=record?.id||crypto.randomUUID(),content=h('div',{class:'form'}),title=input(record?.title||'',{required:true,minLength:2,maxLength:180}),note=textarea('',{required:true,minLength:5,maxLength:4000,rows:2,placeholder:'Objet de la création ou de la modification'}),media=mediaEditor('dossier',id),controls=[];
 content.append(media.node,field('Titre *',title));const grid=h('div',{class:'sq-schema-grid'});content.append(grid);
 const results=await Promise.allSettled(definition.fields.map(async meta=>({meta,control:await fieldControl(area,meta,record?.fields?.[meta.key])})));
 for(const result of results){if(result.status!=='fulfilled'){media.dispose();throw new Error('Le formulaire ne peut pas charger toutes ses références : '+errorMessage(result.reason));}controls.push(result.value);grid.append(result.value.control.node);}content.append(field('Note pour l’historique *',note));let savedRecord=record,busy=false;
 return modal({title:(record?'Modifier · ':'Créer · ')+definition.title,content,wide:true,className:'sq-dossier-editor',beforeClose:()=>!busy,onClose:media.dispose,actions:[{label:'Enregistrer',kind:'primary',icon:'check',onClick:async close=>{if(!title.reportValidity()||!note.reportValidity())return;if(actor!==scope())throw new Error('Le compte a changé.');const fields={};for(const{meta,control}of controls){const v=control.read();if(v!==undefined)fields[meta.key]=v;}busy=true;try{const response=await call('/v1/workflows/dossiers/'+area+'/save',{method:'POST',body:{id,...(savedRecord?{version:savedRecord.version}:{}),kind:definition.kind,title:title.value.trim(),fields,note:note.value.trim()},operationID:crypto.randomUUID()});savedRecord=response.item;await media.save(id);toast(response.message||'Dossier enregistré');busy=false;close();await onSaved();}finally{busy=false;}}}]});
}
export async function openDossier(area,record,definition,canWrite,onChanged=async()=>{}){
 const content=h('div',{class:'stack'});let item=record,data;const dialog=modal({title:record.title,content,wide:true});
 const reload=async()=>{data=await call('/v1/workflows/dossiers/'+area+'/'+record.id);item=data.item;const frozen=['completed','cancelled'].includes(item.state),actions=h('div',{class:'sq-viewer-toolbar'}),steps=h('div',{class:'stack'});
 const action=(kind,extra={})=>{const note=textarea('',{required:true,minLength:5,maxLength:4000,rows:3}),proof=input('',{type:'file'});let fileID;proof.addEventListener('change',async()=>{try{if(proof.files[0])fileID=(await uploadFile(proof.files[0],'workflowAttachment',state.user.id)).id;}catch(e){toast(errorMessage(e),'error');}});modal({title:({activate:'Activer le dossier',complete:'Clôturer le dossier',cancel:'Annuler le dossier',check:'Confirmer le contrôle'})[kind],content:h('div',{class:'form'},field('Note justificative *',note),field('Pièce justificative facultative',proof)),actions:[{label:'Confirmer',kind:'primary',icon:'check',onClick:async close=>{if(!note.reportValidity())return;await call('/v1/workflows/dossiers/'+area+'/'+item.id+'/action',{method:'POST',body:{version:item.version,action:kind,note:note.value,...extra,...(fileID?{fileID}:{})},operationID:crypto.randomUUID()});close();await reload();await onChanged();}}]});};
 if(canWrite&&!frozen){actions.append(button('Modifier',{iconName:'edit',onClick:()=>editDossier(area,definition,item,async()=>{await reload();await onChanged();})}));if(item.state==='draft')actions.append(button('Activer',{kind:'primary',iconName:'check',onClick:()=>action('activate')}));else actions.append(button('Clôturer',{kind:'primary',iconName:'check',onClick:()=>action('complete')}));actions.append(button('Annuler le dossier',{iconName:'close',onClick:()=>action('cancel')}));}
 if(canWrite&&area==='suppliers'&&['portal-request','independent-assignment'].includes(item.kind)){
  actions.append(button('Portail fournisseur et échanges',{iconName:'mail',onClick:async()=>{
   const {openSupplierThread}=await import('./supplier-portal.js');
   openSupplierThread(item,{manage:true,onChanged:async()=>{await reload();await onChanged();}});
  }}));
 }
 for(const [index,label]of definition.steps.entries()){const done=item.checks?.[String(index)]?.done;steps.append(h('div',{class:'sq-dossier-step'},h('input',{type:'checkbox',checked:done,disabled:!canWrite||item.state!=='active','aria-label':label,onChange:e=>{e.target.checked=!!done;action('check',{step:index,done:!done});}}),h('div',{},h('strong',{text:label}),item.checks?.[String(index)]?.note?h('p',{text:item.checks[String(index)].note}):null)));}
 const fields=h('dl',{class:'sq-details'},...definition.fields.map(meta=>h('div',{},h('dt',{text:meta.title}),h('dd',{},displayValue(item.fields?.[meta.key],meta.title))))),history=h('div');const loadHistory=async()=>{let events=[...data.history],cursor=data.nextHistoryCursor;while(cursor){const next=await call('/v1/workflows/dossiers/'+area+'/'+item.id+'?cursor='+cursor);events.push(...next.history);if(next.nextHistoryCursor===cursor)throw new Error('L’historique ne progresse plus.');cursor=next.nextHistoryCursor;}history.replaceChildren(displayValue(events,'Historique'));};
 history.append(displayValue(data.history,'Historique'));if(data.nextHistoryCursor)history.append(button('Charger tout l’historique',{onClick:loadHistory}));content.replaceChildren(h('div',{class:'sq-viewer-toolbar'},statusDot(item.state,labels[item.state]),h('span',{text:`${item.progress}% · version ${item.version}`})),actions,fields,h('h3',{text:'Étapes et preuves'}),steps,h('h3',{text:'Historique'}),history);
 };await reload();return dialog;
}
export async function renderDossiers(area,{kind,tab,title,fixed=false}={}){
 const root=h('div',{class:'sq-pane stack'}),content=h('div'),catalog=await call('/v1/workflows/dossiers/'+area+'/catalog');
 let definition=catalog.definitions.find(d=>d.kind===kind)||catalog.definitions.find(d=>d.tab===tab)||(!fixed?catalog.definitions[0]:null);
 if(!definition)return emptyState('Aucun parcours dans ce périmètre','Les définitions disponibles dépendent de votre compte.');
 const selector=select(definition.kind,catalog.definitions.map(d=>({value:d.kind,label:d.title})));
 const week=h('div',{class:'sq-operation-actions'}),weekLabel=h('strong',{role:'status'});
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const start=new Date(today+'T12:00:00Z');
 start.setUTCDate(start.getUTCDate()-((start.getUTCDay()+6)%7));
 let generation=0;
 const move=days=>{start.setUTCDate(start.getUTCDate()+days);void reload();};
 week.append(button('Semaine précédente',{iconName:'ArrowLeft',onClick:()=>move(-7)}),
  weekLabel,button('Semaine suivante',{iconName:'ArrowRight',onClick:()=>move(7)}));
 async function reload(){
  const local=definition,token=++generation,weekly=local.kind==='staff-shift';
  week.hidden=!weekly;
  const query=new URLSearchParams({kind:local.kind});
  if(weekly){query.set('week',start.toISOString().slice(0,10));weekLabel.textContent='Semaine du '+formatDate(start);}
  content.setAttribute('aria-busy','true');
  try {
   const rows=await pages('/v1/workflows/dossiers/'+area+'?'+query);
   if(token!==generation)return;
   const open=record=>openDossier(area,record,local,catalog.canWrite,reload);
   const actions=record=>[{label:'Fiche, contrôles et historique',icon:'document',group:'Consulter',run:()=>open(record)},
    ...(catalog.canWrite&&!['completed','cancelled'].includes(record.state)?[
     {label:'Modifier',icon:'edit',group:'Gérer',run:()=>editDossier(area,local,record,reload)}]:[])];
   const columns=[{id:'title',label:'Dossier'},{id:'state',label:'État',render:record=>statusDot(record.state,labels[record.state])},
    {id:'progress',label:'Contrôles',value:record=>record.progress+' %'}];
   if(weekly)columns.push({id:'hours',label:'Créneau',value:({fields:{startsAt,startTime,endsAt,endTime}={}})=>
    [startsAt,startTime,'→',endsAt,endTime].filter(Boolean).join(' ')});
   else columns.push({id:'updatedAt',label:'Modifié le',value:record=>formatDate(record.updatedAt)});
   content.replaceChildren(dataTable({rows,name:'dossiers-'+area,columns,onOpen:open,actions,
    selectionActions:selected=>[{label:'Ouvrir les informations',icon:'document',run:()=>modal({title:'Sélection · '+selected.length+' dossier(s)',content:displayValue(selected),wide:true})}]}));
  }catch(error){if(token===generation)content.replaceChildren(emptyState('Dossiers indisponibles',errorMessage(error),'warning'));}
  finally{if(token===generation)content.removeAttribute('aria-busy');}
 }
 selector.addEventListener('change',()=>{definition=catalog.definitions.find(d=>d.kind===selector.value);void reload();});
 root.append(pageHeader({eyebrow:'Parcours métier',title:title||definition.tab,subtitle:'Fiches spécialisées, contrôles documentés et historique des décisions.',
  actions:[catalog.canWrite?button('Nouveau dossier',{kind:'primary',iconName:'add',onClick:()=>editDossier(area,definition,null,reload)}):null,
   button('',{iconName:'sync',ariaLabel:'Actualiser les dossiers',onClick:reload})].filter(Boolean)}),fixed?null:field('Parcours',selector),week,content);
 await reload();
 return root;
}
export async function renderGroup(laneID='direction'){
 const catalog=await call('/v1/workflows/group/catalog'),lanes=catalog.lanes||[];let lane=lanes.find(l=>l.id===laneID)||lanes[0];if(!lane)return emptyState('Aucun parcours autorisé','Le compte ne dispose pas d’un accès à ces activités.');const root=h('div',{class:'sq-pane'}),selector=select(lane.id,lanes.map(l=>({value:l.id,label:l.title}))),guide=h('p',{class:'sq-inline-notice'}),pane=h('div');const show=async()=>{guide.textContent=lane.guide;pane.replaceChildren(await renderDossiers(lane.area,{kind:lane.kinds[0],title:lane.title}));};selector.addEventListener('change',()=>{lane=lanes.find(l=>l.id===selector.value);void show();});root.append(field('Activité du groupe',selector),guide,pane);await show();return root;
}
