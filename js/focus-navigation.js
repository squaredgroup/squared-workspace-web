import { state, setRoute, setState, setAppearance } from "./store.js";
import { SECTIONS, ICONS, NAV_GROUPS, SECTION_DESCRIPTIONS, canAccessSection, canAccessSubpage } from "./config.js";
import { h, icon, button, iconButton, pageHeader, emptyState, profileAvatar } from "./ui.js";
import { normalize } from "./focus-model.js";
import { viewContext } from "./focus-state.js";
import { pinnedSections, toggleSectionPin } from "./navigation-preferences.js";
import { toast } from "./ui.js";
// Add an explicit catalogue destination without renaming or breaking legacy URLs.
SECTIONS.spaces={title:"Espaces",group:"Général"};
ICONS.spaces="Grid";
const allowed=key=>canAccessSection(key,state.user);
const go=key=>setRoute(key,SECTIONS[key]?.subpages?.find(p=>canAccessSubpage(p,state.user))?.id||"");
export function focusTabs(){
  const entries=[{key:"home",title:"Accueil",active:["home","dashboard","today"]},{key:"projects",title:"Projets",active:["projects","missions","validations","deliverables"]},{key:"tasks",title:"Tâches",active:["tasks","planning"]},{key:"messages",title:"Messages",active:["messages","mailbox","notifications"]},{key:"spaces",title:"Plus",active:[]}].filter(item=>allowed(item.key));
  const matched=entries.find(item=>item.active.includes(state.route.section));
  return h("nav",{class:"mobile-tabs focus-tabs","aria-label":"Navigation mobile"},...entries.map(item=>{
    const active=item===matched||(!matched&&item.key==="spaces");
    const opensSidebar=item.key==="spaces";
    return h("button",{type:"button",class:active?"active":"","aria-label":item.title,"aria-current":active&&!opensSidebar?"page":null,
      "aria-expanded":opensSidebar?String(state.sidebarOpen):null,
      onClick:()=>opensSidebar?setState({sidebarOpen:!state.sidebarOpen}):go(item.key)},
      icon(opensSidebar?"grid":item.key,18,active),h("span",{text:item.title}));
  }));
}
export function focusHeader({search,tools,refresh}){
  const route=state.route.section;
  const title=route==="home"?"Accueil":route==="notifications"?"À traiter":SECTIONS[route]?.title||"Workspace";
  const head=h("header",{class:"topbar focus-topbar"},h("div",{class:"breadcrumbs"},h("span",{class:"breadcrumb-line",text:state.workspace?.workspace?.name||"Squared Workspace"}),h("div",{class:"top-title",text:title})),h("div",{class:"top-actions"},iconButton("search","Recherche",search)));
  const actions=head.querySelector(".top-actions");
  const account=h("button",{type:"button",class:"icon-button focus-account","aria-label":"Mon compte",onClick:()=>go("profile")},profileAvatar(state.user,{size:32,ariaHidden:true}));
  const more=iconButton("sliders","Outils Workspace",tools);more.classList.add("sq-mobile-tools-trigger");
  const sync=iconButton("sync","Actualiser les données",event=>refresh(event.currentTarget));sync.classList.add("desktop-only");
  actions.append(sync,more,account);return head;
}
export function renderSpaces(){
  const root=h("div",{class:"focus-spaces"}),results=h("div",{class:"focus-space-groups"}),context=viewContext("spaces",{query:""});
  const search=h("input",{type:"search",class:"search-input",placeholder:"Trouver un espace…","aria-label":"Trouver un espace",value:context.query});
  let pins=pinnedSections();
  const renderItem=key=>{
    const pin=iconButton("star",pins.includes(key)?`Retirer ${SECTIONS[key].title} des favoris`:`Épingler ${SECTIONS[key].title}`,()=>{const result=toggleSectionPin(key);if(result.full)toast("Six favoris maximum. Retirez d’abord une rubrique.","error");pins=pinnedSections();draw();});pin.setAttribute("aria-pressed",String(pins.includes(key)));pin.classList.add("studio-space-pin");
    return h("article",{class:"studio-space-item"},h("button",{class:"button ghost focus-space-link",type:"button",onClick:()=>go(key)},h("span",{class:"studio-space-icon"},icon(key,22)),h("span",{},h("strong",{text:SECTIONS[key].title}),h("small",{text:SECTION_DESCRIPTIONS[key]||"Ouvrir cette rubrique"}))),pin);
  };
  root.append(pageHeader({eyebrow:"Votre périmètre",title:"Espaces",subtitle:"Tous vos modules autorisés, sans perdre le fil."}),search,results);
  function draw(){
    const term=normalize(context.query),groups=[];
    const matches=key=>key!=="spaces"&&allowed(key)&&normalize(SECTIONS[key].title).includes(term);
    const favourites=[...new Set(pins)].filter(matches);
    if(favourites.length)groups.push(h("section",{},h("h2",{text:"Mes favoris"}),h("div",{class:"focus-space-grid"},...favourites.map(renderItem))));
    for(const group of NAV_GROUPS){const keys=group.sections.filter(key=>matches(key)&&!favourites.includes(key));if(keys.length)groups.push(h("section",{},h("h2",{text:group.name}),h("div",{class:"focus-space-grid"},...keys.map(renderItem))));}
    results.replaceChildren(...(groups.length?groups:[emptyState("Aucun espace correspondant","Essayez un autre nom.","search")]));
  }
  search.addEventListener("input",()=>{context.query=search.value;draw();});draw();return root;
}
