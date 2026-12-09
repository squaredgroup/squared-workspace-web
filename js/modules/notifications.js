import { state, setRoute } from "../store.js";
import { canAccessSection } from "../config.js";
import { loadWorkspace, saveCoreEntity } from "../api.js";
import { h, pageHeader, button, emptyState, relativeDate, toast, errorMessage, icon, searchField } from "../ui.js";
import { viewContext } from "../focus-state.js";
import { normalize, notificationTarget, sectionForDomain, isFinished } from "../focus-model.js";
import { openRecord, recordRow } from "../focus-records.js";

const isRead = value => Boolean(value?.isRead ?? value?.is_read ?? value?.payload?.isRead ?? value?.payload?.is_read);
const titleOf = value => value?.title || value?.payload?.title || value?.payload?.subject || "Notification Workspace";
const bodyOf = value => value?.body || value?.message || value?.payload?.body || value?.payload?.message || value?.payload?.detail || "";
const dateOf = value => value?.createdAt || value?.created_at || value?.updatedAt || value?.updated_at || value?.payload?.createdAt || null;

export async function renderNotifications({panel=false,onOpen,onUnreadCount}={}){
  const root = h("div", {class: `focus-inbox ${panel ? "sq-notification-preview" : "sq-notification-page"}`});
  if(panel && state.settings?.showNotificationPreviews === false){
    root.append(emptyState("Aperçus masqués", "Consultez la page complète pour lire vos notifications.", "notification"));
    return root;
  }
  const results = h("div", {class:"sq-notification-list"});
  const decisions = h("section", {class:"focus-home-group"});
  const context = viewContext(panel ? "notification-preview" : "notifications", {query:"",filter:"all"});
  const search = h("input", {class:"search-input",type:"search",placeholder:"Rechercher une notification…",value:context.query});
  const all = button("Toutes", {onClick:()=>{context.filter="all";draw();}});
  const unread = button("Non lues", {onClick:()=>{context.filter="unread";draw();}});
  const controls = h("div", {class:"notification-toolbar"},
    h("div", {class:"segmented",role:"group","aria-label":"Filtrer les notifications"}, all, unread),
    panel ? null : searchField(search,"Rechercher une notification"));

  async function reload(){
    try { await loadWorkspace(); draw(); }
    catch(error) { toast(errorMessage(error), "error"); }
  }
  async function markRead(value, control){
    control.disabled = true;
    const now = new Date().toISOString();
    try{
      await saveCoreEntity("notifications",{...value,isRead:true,is_read:true,readAt:now,
        payload:{...(value.payload||{}),isRead:true,is_read:true,readAt:now}});
      await reload();
      toast("Notification marquée comme lue");
    }catch(error){ toast(errorMessage(error),"error"); }
    finally{ control.disabled = false; }
  }
  function notice(value){
    const target = notificationTarget(value);
    const section = target ? sectionForDomain(target.domain) : null;
    const canOpen = section && canAccessSection(section,state.user);
    const read = isRead(value);
    return h("article",{class:`notification-card ${read ? "read" : "unread"}`},
      h("span",{class:"notification-icon","aria-hidden":"true"},icon(canOpen?section:"notification",17,!read)),
      h("div",{class:"notification-copy"},
        h("h3",{text:titleOf(value)}),bodyOf(value)?h("p",{text:bodyOf(value)}):null,
        dateOf(value)?h("time",{class:"notification-meta",text:relativeDate(dateOf(value))}):null),
      h("div",{class:"focus-notification-actions"},
        canOpen?button("Ouvrir",{iconName:"ArrowRight",onClick:()=>{onOpen?.();openRecord(target.domain,target.id);}}):null,
        read?null:button("Marquer comme lue",{iconName:"check",small:true,kind:"ghost",onClick:event=>markRead(value,event.currentTarget)})));
  }
  function draw(){
    const notifications = [...(state.workspace?.notifications||[])].sort((a,b)=>new Date(dateOf(b)||0)-new Date(dateOf(a)||0));
    const unreadCount = notifications.filter(value=>!isRead(value)).length;
    onUnreadCount?.(unreadCount);
    all.setAttribute("aria-pressed",String(context.filter==="all"));
    unread.setAttribute("aria-pressed",String(context.filter==="unread"));
    all.querySelector("span").textContent = `Toutes (${notifications.length})`;
    unread.querySelector("span").textContent = `Non lues (${unreadCount})`;
    if(!panel){
      const pending = canAccessSection("validations",state.user)
        ? (state.workspace?.validations||[]).filter(item=>!isFinished(item)) : [];
      decisions.hidden = !pending.length;
      decisions.replaceChildren(...[
        h("h2",{text:"Décisions en attente"}), ...pending.slice(0,5).map(item=>recordRow("validations",item)),
        pending.length>5 ? button("Toutes les validations",{onClick:()=>setRoute("validations","pending")}) : null
      ].filter(Boolean));
    }
    const term = normalize(context.query.trim());
    const visible = notifications.filter(item=>(context.filter==="all"||!isRead(item))&&normalize(`${titleOf(item)} ${bodyOf(item)}`).includes(term));
    results.replaceChildren(...(visible.length ? visible.map(notice) : [
      emptyState(term?"Aucun résultat":context.filter==="unread"?"Tout est lu":"Aucune notification",
        term?"Essayez un autre mot-clé.":"Les nouvelles notifications apparaîtront ici.","notification")
    ]));
  }
  search.addEventListener("input",()=>{context.query=search.value;draw();});
  if(!panel) root.append(pageHeader({eyebrow:"Workspace",title:"Notifications",actions:[
    button("Actualiser",{iconName:"sync",onClick:reload})
  ]}),decisions);
  root.append(controls,results);
  draw();
  return root;
}
