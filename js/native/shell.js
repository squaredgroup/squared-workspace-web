import { state,setState,setRoute,setAppearance,goBack,goForward,navigationIndex,navigationLength } from '../store.js';
import { SECTIONS,NAV_AREAS,canAccessSection,canAccessSubpage,iconPath,navigationAreaDestination } from '../config.js';
import { h,icon,iconButton,button,profileAvatar,roleLabel,modal,toast } from '../ui.js';
import { actionMenu,hasAny,scope } from './components.js';
import { activeUnreadNotifications } from './dashboard-projection.js';
const expanded=new Map();
const branchKey=id=>scope()+':'+id;
const isOpen=id=>expanded.has(branchKey(id))?expanded.get(branchKey(id)):NAV_AREAS.find(a=>a.id===id)?.sections.includes(state.route.section)||false;
function creationActions(section){
 const core={projects:'projects',missions:'missions',tasks:'tasks',planning:'events',documents:'documents',contracts:'contracts',clients:'clients',deliverables:'deliverables',resources:'resources'};
 const permissions={projects:'manageProjects',missions:'manageMissions',tasks:'manageTasks',events:'manageTasks',documents:'manageDocuments',contracts:'manageContracts',clients:'manageClients',deliverables:'manageDeliverables',resources:'manageOrganization'};
 if(core[section]&&hasAny(permissions[core[section]]))return [{label:'Créer '+({projects:'un projet',missions:'une mission',tasks:'une tâche',planning:'un événement',documents:'un fichier',contracts:'un contrat',clients:'un client',deliverables:'un livrable',resources:'une ressource'})[section],icon:'add',group:'Créer',run:async()=>{const{editRecord}=await import('../focus-records.js');editRecord(core[section],null,()=>window.dispatchEvent(new Event('sq:refresh')));}}];
 const actions={finance:[['Nouveau devis','finance','post_quotes'],['Nouvelle facture','finance','post_invoices'],['Saisie comptable','accounting','post_accounting_entries']],commercial:[['Nouveau prospect','business_circuits','post_workflows_leads']],suppliers:[['Créer un fournisseur','purchasing','post_workflows_suppliers']],marketing:[['Créer une campagne','marketing',null]],people:[['Ajouter une personne','people',null]],mailbox:[['Nouvel e-mail','mail',null]],messages:[['Nouvelle conversation','messages',null]],communications:[['Importer des fichiers','communication_library',null]],webContent:[['Créer un contenu','cms',null]],siteSystem:[['Ajouter un site','sites',null]]};
 return (actions[section]||[]).map(([label,group,action])=>({label,icon:'add',group:'Créer',run:async()=>{
  if(section==='finance'&&group==='finance'){const{editFinancialDocument}=await import('./finance.js');return editFinancialDocument(label.includes('devis')?'quotes':'invoices');}
  if(section==='commercial'||section==='suppliers'){const{specializedForm}=await import('../modules/data.js');return specializedForm(section==='commercial'?'leads':'suppliers',null,()=>window.dispatchEvent(new Event('sq:refresh')));}
  if(['people','marketing','webContent'].includes(section)){setRoute(section,section==='people'?'personnes':section==='marketing'?'campagnes':'studio');window.dispatchEvent(new Event('sq:refresh'));return;}
  if(section==='communications'){const{importCommunication}=await import('./explorer.js');return importCommunication();}
  if(section==='siteSystem'){const{editSite}=await import('./sites.js');return editSite();}
  if(section==='mailbox'){const{openMailComposer}=await import('../modules/mail-composer.js');if(openMailComposer)return openMailComposer(()=>window.dispatchEvent(new Event('sq:refresh')));}
  const{contracts,openOperation,operationLabel,groupAllowed}=await import('./workflows.js');if(!groupAllowed(group,true))throw new Error('Cette création n’est pas autorisée.');const c=await contracts();const candidates=c.operations.filter(o=>o.group===group&&!o.readOnly&&o.method==='POST'&&!o.path.includes('/:'));const paths={finance:label.includes('devis')?'/v1/workflows/finance/quotes':label.includes('facture')?'/v1/workflows/finance/invoices':'/v1/workflows/accounting/entries',commercial:'/v1/workflows/leads',suppliers:'/v1/workflows/suppliers',messages:'/v1/conversations'};const op=c.operations.find(o=>o.action===action)||candidates.find(o=>o.path===paths[section])||(!paths[section]?candidates[0]:null);if(op)return openOperation(op);setRoute(section);window.dispatchEvent(new Event('sq:refresh'));
 }}));
}
export function createMenu(section=state.route.section){
 const direct=creationActions(section);if(direct.length)return actionMenu(direct,{label:'Ajouter dans '+(SECTIONS[section]?.title||'Workspace'),iconName:'add'});
 const all=NAV_AREAS.flatMap(area=>area.sections.filter(s=>canAccessSection(s,state.user)).flatMap(s=>creationActions(s)));return actionMenu(all,{label:'Créer dans Workspace',iconName:'add'});
}
function navigationPages(section){return(SECTIONS[section]?.subpages||[]).filter(p=>canAccessSubpage(p,state.user));}
export function areaBranch(area){
 const sections=area.sections.filter(s=>canAccessSection(s,state.user));if(!sections.length||area.entry&&!navigationPages(sections[0]).some(page=>page.id===area.entry))return null;
 const active=sections.includes(state.route.section),children=h('div',{class:'sq-branch-children',hidden:!isOpen(area.id)}),hasChildren=sections.length>1||navigationPages(sections[0]).length>0;
 const root=h('div',{class:'sq-branch sq-area-branch'}),count=areaNotificationCount(area),selectedSection=sections[0];
 const renderChildren=()=>{children.replaceChildren();if(sections.length===1){for(const page of navigationPages(selectedSection))children.append(pageItem(selectedSection,page));return;}
  for(const section of sections){const pages=navigationPages(section),sectionOpen=expanded.get(branchKey('section:'+section))===true,nested=h('div',{class:'sq-branch-children',hidden:!sectionOpen}),branch=h('div',{class:'sq-section-branch'});const select=()=>{if(pages.length){const next=nested.hidden;nested.hidden=!next;expanded.set(branchKey('section:'+section),next);sectionChevron.setAttribute('aria-expanded',String(next));sectionChevron.replaceChildren(icon(next?'ChevronUp':'ChevronDown',12));if(next&&state.route.section!==section)setRoute(section);}else setRoute(section);};
   const sectionChevron=h('button',{class:'sq-branch-tool',type:'button','aria-label':'Déplier ou replier '+SECTIONS[section].title,'aria-expanded':String(sectionOpen),onClick:select},icon(sectionOpen?'ChevronUp':'ChevronDown',12));if(!pages.length)sectionChevron.hidden=true;
   const plus=sectionCreation(section);branch.append(h('div',{class:'sq-branch-head '+(state.route.section===section?'is-active':'')},h('button',{class:'nav-item '+(state.route.section===section?'active':''),type:'button',onClick:select},icon(section,14,state.route.section===section),h('span',{class:'nav-label',text:SECTIONS[section].title})),sectionChevron,plus));for(const page of pages)nested.append(pageItem(section,page));branch.append(nested);children.append(branch);
  }
 };
 const toggle=()=>{if(!hasChildren){setRoute(selectedSection);return;}const next=children.hidden;children.hidden=!next;expanded.set(branchKey(area.id),next);chevron.setAttribute('aria-expanded',String(next));chevron.replaceChildren(icon(next?'ChevronUp':'ChevronDown',12));if(next&&!active)setRoute(selectedSection,area.entry||(area.id==='operations'?'operations':''));};
 const chevron=h('button',{class:'sq-branch-tool',type:'button','aria-label':'Déplier ou replier '+area.title,'aria-expanded':String(!children.hidden),onClick:toggle},icon(children.hidden?'ChevronDown':'ChevronUp',12));if(!hasChildren)chevron.hidden=true;
 const areaActions=sections.flatMap(creationActions),plus=areaActions.length?actionMenu(areaActions,{label:'Ajouter dans '+area.title,iconName:'add'}):null;plus?.classList.add('sq-branch-tool','sq-branch-add');
 root.append(h('div',{class:'sq-branch-head '+(active?'is-active':'')},h('button',{class:`nav-item nav-area-item ${active?'active':''}`,type:'button','aria-current':active?'page':null,onClick:toggle},icon(area.id==='dashboard'?'Home':selectedSection,14,active),h('span',{class:'nav-label',text:area.title})),count?h('span',{class:'sq-sidebar-count','aria-label':count+' notification(s)'},h('i'),h('span',{text:count})):null,chevron,plus),children);renderChildren();return root;
}
function sectionCreation(section){const actions=creationActions(section);if(!actions.length)return null;const plus=actionMenu(actions,{label:'Ajouter dans '+SECTIONS[section].title,iconName:'add'});plus.classList.add('sq-branch-tool','sq-branch-add');return plus;}
function pageItem(section,page){const active=state.route.section===section&&state.route.subpage===page.id;return h('div',{class:'sq-branch-head sq-page-item '+(active?'is-active':'')},h('button',{class:'nav-item '+(active?'active':''),type:'button',onClick:()=>setRoute(section,page.id)},icon(page.icon||section,14,active),h('span',{class:'nav-label',text:page.title})),sectionCreation(section));}
function areaNotificationCount(area){
 const metadata=new Map((state.workspace?.enterprise?.notificationMetadata||[]).map(row=>[row.notificationID,row]));return activeUnreadNotifications(state.workspace,state.user).filter(raw=>{const row={...raw,...raw.payload},meta=metadata.get(row.id),section=row.section||row.rootSection||meta?.section;return section?area.sections.includes(section):area.id==='dashboard';}).length;
}
export function toolsSection(){return h('section',{class:'studio-nav-section sq-tools','aria-label':'Outils et aide'},h('span',{class:'studio-nav-heading',text:'Outils et aide'}),...[
 ['spaces','Espaces','grid',''],['trash','Corbeille','trash',''],['settings','Paramètres','settings',''],['support','Aide et support','HelpSign',''],['resources','Documentation','document','wiki'],['settings','Nouveautés','Sparkles','updates'],['dashboard','Synchronisation','sync','synchronization']
 ].filter(([section])=>canAccessSection(section,state.user)).map(([section,title,name,page])=>h('button',{type:'button',class:`nav-item ${state.route.section===section&&(!page||state.route.subpage===page)?'active':''}`,onClick:()=>setRoute(section,page)},icon(name,17),h('span',{text:title}))));}
export function nativeTopbar({search,refresh,notifications,tools,logout}){
 const mode=document.documentElement.dataset.theme||'light';
 const theme=actionMenu([['system','Système','computer'],['light','Clair','sun'],['dark','Sombre','moon']]
   .map(([value,label,icon])=>({label,icon,selected:state.appearance.mode===value,run:()=>setAppearance({mode:value})})),
   {label:'Apparence',iconName:mode==='light'?'sun':'moon'});
 const name=`${state.user?.firstName||state.user?.first_name||''} ${state.user?.lastName||state.user?.last_name||''}`.trim()||state.user?.email||'Membre';
 const inspector=iconButton('inspector','Inspecteur et parcours de la page',async()=>{const{openWorkflowCenter}=await import('./workflows.js');await openWorkflowCenter();});
 const back=iconButton('ChevronDown','Retour',goBack),forward=iconButton('ChevronDown','Suivant',goForward);back.classList.add('sq-history-back');forward.classList.add('sq-history-forward');back.disabled=navigationIndex===0;forward.disabled=navigationIndex>=navigationLength;
 const profile=actionMenu([{label:'Mon profil',icon:'user',group:'Compte',run:()=>setRoute('profile')},{label:'Paramètres',icon:'settings',group:'Compte',run:()=>setRoute('settings')},{label:'Déconnexion',icon:'logout',group:'Session',run:logout}],{label:'Options du profil',iconName:'user'});profile.classList.add('top-profile');profile.replaceChildren(profileAvatar(state.user,{size:28,ariaHidden:true}));
 const create=createMenu();create.classList.add('sq-top-create');create.replaceChildren(icon('Plus4',17));
 const section=SECTIONS[state.route.section];
 const page=section?.subpages?.find(p=>p.id===state.route.subpage)?.title;
 const current=page&&page!==section.title?`${section.title} / ${page}`:section?.title||'Accueil';
 const mobileBrand=h('button',{class:'sq-phone-brand',type:'button','aria-label':'Ouvrir la navigation',
   'aria-expanded':String(state.sidebarOpen),onClick:()=>setState({sidebarOpen:!state.sidebarOpen})},
   h('img',{src:'/assets/squaredgroup-logo.png',width:30,height:30,alt:''}),h('span',{text:'Workspace'}));
 const phoneCreate=createMenu();
 phoneCreate.replaceChildren(icon('Plus4',17));
 const phone=h('div',{class:'sq-phone-topbar'},mobileBrand,iconButton('search','Rechercher',search),
   notifications(),phoneCreate,iconButton('More','Outils de l’espace',tools));
 return h('header',{class:'topbar'},h('div',{class:'sq-topbar-leading'},iconButton('SidebarLeft','Déplier ou replier la barre latérale',()=>setState({sidebarOpen:!state.sidebarOpen,desktopSidebarCollapsed:!state.desktopSidebarCollapsed})),h('div',{class:'sq-history'},back,forward),h('div',{class:'native-greeting'},h('span',{'aria-hidden':'true',text:'👋'}),h('strong',{class:'sq-greeting-full',text:`Bonjour, ${name}`}),h('strong',{class:'sq-greeting-short',text:state.user?.firstName||'Bonjour'}))),
 h('div',{class:'sq-home-search'},iconButton('Home','Revenir à l’accueil',()=>setRoute('home')),h('button',{class:'native-global-search',type:'button','aria-label':'Rechercher dans Workspace',onClick:search},icon('search',17),h('span',{text:current}),h('kbd',{text:'⌘ K'}))),
 h('div',{class:'top-actions'},iconButton('UpdateRight','Synchroniser',e=>refresh(e.currentTarget)),inspector,iconButton('settings','Paramètres',()=>setRoute('settings')),theme,iconButton('document','Documentation',()=>setRoute('documentation')),iconButton('HelpSign','Aide et support',()=>setRoute('support')),notifications(),profile,create),phone);
}
export function unifiedNavigation(){
 if(state.route.section==='home')return h('nav',{class:'sq-unified-tabs',hidden:true});
 const area=NAV_AREAS.find(a=>a.sections.includes(state.route.section));if(!area)return h('nav',{class:'sq-unified-tabs'});const sections=area.sections.filter(s=>canAccessSection(s,state.user)),strip=h('div',{class:'sq-tab-strip'}),bar=h('nav',{class:'sq-unified-tabs','aria-label':area.title});if(!sections.length)return bar;
 const currentSection=state.route.section;
 const metadata=SECTIONS[currentSection];
 const pages=metadata.internalNavigation?[]:navigationPages(currentSection);
 if(sections.length===1&&pages.length<2)return bar;
 if(sections.length>1){
  for(const section of sections){
   const active=section===currentSection;
   strip.append(h('button',{type:'button',class:'sq-tab '+(active?'active':''),'aria-current':active?'location':null,
     onClick:()=>setRoute(section)},icon(section,14,active),h('span',{text:SECTIONS[section].title})));
  }
 }
 if(pages.length){
  if(sections.length>1)strip.append(h('span',{class:'sq-tab-divider','aria-hidden':'true'}));
  for(const [index,page] of pages.entries()){
   const active=state.route.subpage===page.id||!state.route.subpage&&index===0;
   strip.append(h('button',{type:'button',class:'sq-tab sq-subtab '+(active?'active':''),'aria-current':active?'page':null,
     onClick:()=>setRoute(currentSection,page.id)},icon(page.icon||currentSection,14,active),h('span',{text:page.title})));
  }
 }
 const currentPage=pages.find(page=>page.id===state.route.subpage)||pages[0];
 const mobile=actionMenu([
  ...(sections.length>1?sections.map(section=>({label:SECTIONS[section].title,icon:section,group:'Modules',selected:section===currentSection,run:()=>setRoute(section)})):[]),
  ...pages.map(page=>({label:page.title,icon:page.icon,group:'Rubriques',selected:page===currentPage,run:()=>setRoute(currentSection,page.id)}))
 ],{label:'Choisir un module ou une rubrique',iconName:currentSection,text:metadata.title});
 mobile.classList.add('sq-phone-navigation');
 if(currentPage&&currentPage.title!==metadata.title)mobile.append(h('small',{text:currentPage.title}));
 mobile.append(icon('ChevronDown',13));
 bar.append(strip,mobile);return bar;
}

export function folderSidebar(){
 const host=h('section',{class:'studio-nav-section sidebar-files','aria-label':'Dossiers'}),heading=h('span',{class:'studio-nav-heading',text:'Dossiers'}),body=h('div');host.append(heading,body);if(!hasAny('readWorkspace','manageDocuments'))return host;const actor=scope();
 import('./explorer.js').then(async({documentFolders,createDocumentFolder,folderAction})=>{const folders=await documentFolders();if(scope()!==actor||!host.isConnected)return;const byPath=new Map(folders.map(f=>[f.content.description,f]));const paths=new Set(byPath.keys());for(const path of [...paths]){const parts=path.split('/').filter(Boolean);for(let n=2;n<parts.length;n++)paths.add('/'+parts.slice(0,n).join('/'));}
 const open=path=>{state.nativeDocumentFolder=path;setRoute('documents');window.dispatchEvent(new Event('sq:refresh'));};
 const branch=(path,depth=0)=>{if(depth>64)return null;const row=byPath.get(path),childrenPaths=[...paths].filter(p=>p!==path&&p.split('/').slice(0,-1).join('/')===path).sort((a,b)=>a.localeCompare(b,'fr')),children=h('div',{class:'sq-branch-children',hidden:!isOpen('folder:'+path)}),label=path.split('/').pop(),chevron=h('button',{class:'sq-branch-tool',type:'button','aria-label':'Déplier '+label,'aria-expanded':String(!children.hidden),onClick:()=>{children.hidden=!children.hidden;expanded.set(branchKey('folder:'+path),!children.hidden);chevron.replaceChildren(icon(children.hidden?'ChevronDown':'ChevronUp',13));chevron.setAttribute('aria-expanded',String(!children.hidden));}},icon(children.hidden?'ChevronDown':'ChevronUp',13));if(!childrenPaths.length)chevron.style.visibility='hidden';
 const actions=[{label:'Créer un sous-dossier',icon:'folder',group:'Créer',run:()=>createDocumentFolder(path)},...(row?[{label:'Renommer',icon:'edit',group:'Organiser',run:async()=>{const {modal,field,input}=await import('../ui.js');const name=input(label,{required:true});modal({title:'Renommer le dossier',content:field('Nom',name),actions:[{label:'Enregistrer',kind:'primary',onClick:async close=>{if(!name.reportValidity())return;await folderAction(row,'rename',{name:name.value});close();window.dispatchEvent(new Event('sq:sidebar-update'));}}]});}},{label:'Mettre à la corbeille',icon:'trash',group:'Supprimer',danger:true,run:async()=>{await folderAction(row,'trash');window.dispatchEvent(new Event('sq:sidebar-update'));}}]:[])],plus=actionMenu(actions,{label:'Actions du dossier '+label,iconName:'add'});plus.classList.add('sq-branch-tool','sq-branch-add');for(const child of childrenPaths)children.append(branch(child,depth+1));
 return h('div',{class:'sq-branch'},h('div',{class:'sq-branch-head'},h('button',{type:'button',class:'nav-item',onClick:()=>open(path)},icon('folder',17),h('span',{class:'nav-label',text:label})),chevron,hasAny('manageDocuments')?plus:null),children);};
 body.append(button('Tous les fichiers',{iconName:'folder',onClick:()=>open('/Documents')}),...[...paths].filter(path=>path.split('/').filter(Boolean).length===2).sort().map(path=>branch(path)),hasAny('manageDocuments')?button('Créer un dossier',{iconName:'add',onClick:()=>createDocumentFolder('/Documents')}):null);
 }).catch(()=>{if(scope()===actor&&host.isConnected)body.replaceChildren(button('Ouvrir les fichiers',{iconName:'folder',onClick:()=>setRoute('documents')}));});return host;
}
