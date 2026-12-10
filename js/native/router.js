import { viewContext } from '../focus-state.js';
import { scope } from './components.js';
import { state,setRoute } from '../store.js';
import { SECTIONS,canAccessSection,canAccessSubpage } from '../config.js';
import { h,button,pageHeader,select,field,emptyState,card,errorMessage } from '../ui.js';
import { renderBusinessPage,renderWorkflowGroup,SECTION_GROUPS } from './workflows.js';
import { renderGroup,renderDossiers } from './dossiers.js';
const pilotageLanes={direction:'direction',entities:'direction',products:'products',projects:'execution',clients:'clients',commercial:'offers',purchases:'finance',finance:'finance',services:'execution',people:'people',files:'media',marketing:'marketing',sites:'sites',cms:'marketing',communications:'communication',legal:'media',governance:'direction',support:'clients',capacity:'execution',data:'products',mobile:'direction'};
function directory(){const query=select('',[{value:'',label:'Choisir une rubrique'},...Object.entries(SECTIONS).filter(([key])=>canAccessSection(key,state.user)).map(([value,meta])=>({value,label:meta.title}))]),results=h('div',{class:'sq-documentation-grid'});const draw=()=>{const sections=Object.entries(SECTIONS).filter(([key])=>canAccessSection(key,state.user)&&(!query.value||key===query.value));results.replaceChildren(...sections.map(([key,meta])=>card(meta.title,'Rubriques et parcours disponibles selon vos droits.',h('div',{class:'stack'},button('Ouvrir '+meta.title,{iconName:key,onClick:()=>setRoute(key)}),...(meta.subpages||[]).filter(page=>canAccessSubpage(page,state.user)).map(page=>button(page.title,{onClick:()=>setRoute(key,page.id)}))))));};query.addEventListener('change',draw);draw();return h('div',{class:'sq-pane'},pageHeader({eyebrow:'Outils et aide',title:'Documentation & parcours',subtitle:'Retrouvez les modules de votre espace et leurs sous-pages.'}),h('div',{class:'sq-inline-notice'},h('strong',{text:'Prise en main'}),h('p',{text:'Renseignez vos clients et projets, attribuez les responsabilités, puis reliez missions, échéances, fichiers et engagements. Les fonctions proposées dépendent des droits de votre compte.'})),field('Rubrique',query),results);}
async function combined(section,subpage,renderExtra,{label='Parcours métier',initial='records'}={}){
 const root=h('div',{class:'sq-pane'}),mode=select(initial,[{value:'records',label:'Fiches de la rubrique'},{value:'workflows',label}]),pane=h('div');const show=async()=>{pane.replaceChildren(h('p',{text:'Chargement de la vue…'}));try{if(mode.value==='records'){const{renderDataSection}=await import('../modules/data.js');pane.replaceChildren(await renderDataSection(section,subpage));}else pane.replaceChildren(await renderExtra());}catch(e){pane.replaceChildren(emptyState('Vue indisponible',errorMessage(e)));}};mode.addEventListener('change',()=>void show());root.append(field('Vue',mode),pane);await show();return root;
}
export async function renderNativePage(section,subpage=''){
 if(section==='home'||(section==='today'&&subpage==='personal-notes')){
  const {renderHome,renderPersonalNotes}=await import('./home.js');return section==='home'?renderHome():renderPersonalNotes();
 }
 if(section==='map'){const {renderWorldMap}=await import('./world-map.js');return renderWorldMap();}
 if(section==='supplierPortal'){
  const {renderSupplierPortal}=await import('./supplier-portal.js');return renderSupplierPortal();
 }
 if(section==='finance'&&['incoming-electronic-invoices','electronic-invoicing'].includes(subpage)){
  const finance=await import('./electronic-invoices.js');return subpage==='incoming-electronic-invoices'?finance.renderIncomingInvoices():finance.renderQualification();
 }
 if(section==='team'){
  const overview=SECTIONS.team.subpages.find(page=>page.id==='human-resources');
  if(!subpage&&!canAccessSubpage(overview,state.user)){
   const {renderTeam}=await import('../modules/team.js');return renderTeam('members');
  }
  const {renderHumanResources}=await import('./human-resources.js');const page=await renderHumanResources(subpage||'human-resources');if(page)return page;
 }
 if(subpage.startsWith('site-wix-')){const{renderSiteIntegration}=await import('./site-integration.js');return renderSiteIntegration(subpage.slice(9));}
 if(section==='documentation')return directory();
 if(section==='shortcuts')return h('div',{class:'sq-pane'},pageHeader({eyebrow:'Outils et aide',title:'Raccourcis clavier'}),...[[['⌘ K','Ctrl K'],'Rechercher dans Workspace'],[['Échap'],'Fermer le menu ou la fenêtre active'],[['Tab','Maj Tab'],'Parcourir les commandes'],[['↑','↓'],'Choisir une option dans les menus'],[['Entrée'],'Activer la commande sélectionnée']].map(([keys,label])=>h('div',{class:'sq-shortcut-row'},h('span',{text:label}),h('span',{},...keys.map(text=>h('kbd',{text}))))));
 if(section==='trash'||subpage==='archives'&&!['siteSystem','messages','mailbox'].includes(section)){const{renderTrash}=await import('./trash.js');return renderTrash({archives:section!=='trash',entityKind:section==='projects'?'project':undefined});}
 if(state.route.item)return null;
 if(section==='validations'){const {renderValidations}=await import('./validations.js');return renderValidations(subpage);}
 if(section==='activity'&&(subpage==='operations'||subpage.startsWith('op-'))){const {renderOperations}=await import('./operations.js');return renderOperations(subpage);}
 if(section==='reports'){const {renderStatistics}=await import('./insights.js');return renderStatistics(subpage);}
 if(section==='documents'&&subpage==='imports'){const {importCenter}=await import('./evolution.js');return importCenter();}
 if(section==='documents'&&['production-studio','galet-documents'].includes(subpage)){
  const production=await import('./production.js');
  return subpage==='production-studio'?production.renderProduction():production.renderDocumentAnalysis();
 }
 if(section==='resources'&&subpage==='wiki'){const {wiki}=await import('./evolution.js');return wiki();}
 if(section==='dashboard'&&['getting-started','client-portal','synchronization','product-sources','pilotage-products'].includes(subpage)){const api=await import('./evolution.js');return subpage==='getting-started'?api.gettingStarted():subpage==='client-portal'?api.clientPortal():subpage==='synchronization'?api.synchronization():api.productConsole(subpage==='product-sources'?'sources':'overview');}
 if(section==='clients'&&subpage==='portal'){const {clientPortal}=await import('./evolution.js');return clientPortal();}
 if(section==='automations'&&subpage==='flow'){const {automationGraph}=await import('./evolution.js');return automationGraph();}
 if(section==='communications'){
  const {renderExplorer}=await import('./explorer.js');const root=h('div',{class:'sq-pane'}),preferences=viewContext('communication-area:'+scope(),{mode:'library'}),selector=select(preferences.mode,[{value:'library',label:'Bibliothèque de fichiers'},{value:'broadcasts',label:'Diffusions & programmation'},{value:'campaigns',label:'Campagnes internes'}]),body=h('div');const show=async()=>{try{body.replaceChildren(selector.value==='library'?await renderExplorer(true):selector.value==='campaigns'?await renderDossiers('communication',{kind:'campaign-brief'}):await renderWorkflowGroup('communications',{section,title:'Diffusions & programmation'}));}catch(e){body.replaceChildren(emptyState('Chargement indisponible',errorMessage(e)));}};const tabs=h('nav',{class:'sq-inline-tabs','aria-label':'Espace Communication'});for(const option of selector.options)tabs.append(h('button',{type:'button',class:selector.value===option.value?'active':'','aria-pressed':String(selector.value===option.value),onClick:()=>{selector.value=option.value;preferences.mode=option.value;for(const node of tabs.children){const active=node.textContent===option.textContent;node.classList.toggle('active',active);node.setAttribute('aria-pressed',String(active));}void show();},text:option.textContent}));root.append(tabs,body);await show();return root;
 }
 if(section==='planning'&&['','calendar'].includes(subpage)){const{renderCalendar}=await import('./calendar.js');return renderCalendar();}
 if(section==='documents'&&!subpage.startsWith('pilotage-')){const{renderExplorer}=await import('./explorer.js');return renderExplorer(false);}
 if(section==='siteSystem'){const{renderSites}=await import('./sites.js');return renderSites(subpage);}
 if(subpage.startsWith('pilotage-')){
  const key=subpage.slice(9);if(key==='capacity')return renderWorkflowGroup('projects_planning',{section,title:'Capacité & planification'});if(key==='data')return renderWorkflowGroup('reports',{section,title:'Qualité & indicateurs'});return renderGroup(pilotageLanes[key]||'direction');
 }
 if(section==='governance')return combined(section,subpage,()=>renderDossiers('governance',{tab:SECTIONS[section].subpages?.find(p=>p.id===subpage)?.nativeID}),{label:'Risques, décisions et contrôles',initial:['registre-des-risques','reunions','decisions'].includes(subpage)?'workflows':'records'});
 if(section==='finance'&&['devis-ventes','factures-clients'].includes(subpage)){const{renderFinancialDocuments}=await import('./finance.js');return renderFinancialDocuments(subpage==='devis-ventes'?'quotes':'invoices');}
 if(section==='finance'&&subpage==='comptabilite')return combined(section,subpage,async()=>{
  const {renderClosingControls}=await import('./accounting-closing.js');
  const controls=await renderClosingControls().catch(error=>emptyState('Contrôles de clôture indisponibles',errorMessage(error)));
  return h('div',{class:'sq-pane'},controls,await renderBusinessPage(section,subpage));
 },{label:'Comptabilité et clôture',initial:'workflows'});
 if(section==='finance'||section==='timeExpenses'||section==='automations')return combined(section,subpage,()=>renderBusinessPage(section,subpage),{initial:section==='automations'||['comptabilite','tresorerie','flux-inter-poles','feuilles-de-temps','depenses'].includes(subpage)?'workflows':'records'});
 if(section==='contracts'&&subpage==='legal')return combined(section,subpage,()=>renderDossiers('legal'),{label:'Dossiers juridiques et droits des médias'});
 if(section==='suppliers'&&['contacts','contrats','garanties','evaluations','risques','disponibilites','portail-fournisseurs'].includes(subpage))return renderDossiers('suppliers',{tab:SECTIONS[section].subpages?.find(p=>p.id===subpage)?.nativeID});
 if(section==='commercial'&&['propositions','previsions','suivi-client'].includes(subpage))return subpage==='suivi-client'?renderDossiers('clients',{kind:'success'}):combined(section,subpage,()=>renderGroup('offers'),{label:'Offres versionnées et configuration'});
 if(section==='marketing'&&subpage==='calendrier-editorial')return combined(section,subpage,()=>renderDossiers('marketing',{kind:'editorial-plan'}),{label:'Planification, validations et preuves de publication'});
 if(section==='settings'&&['operations','data','privacy'].includes(subpage))return renderWorkflowGroup(subpage==='privacy'?'privacy':'operations',{section,title:subpage==='privacy'?'Confidentialité':'Fiabilité & récupération'});
 return null;
}
