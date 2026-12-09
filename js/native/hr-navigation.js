export const hrPages = [
  ['human-resources', 'Vue d’ensemble RH', 'grid', ['viewHR', 'manageHR', 'manageSuppliers', 'viewFinance', 'manageFinance'], 'Retrouvez vos prestataires, le planning et les dossiers du personnel.'],
  ['independent-activity', 'Mon activité indépendante', 'wallet', ['viewFinance', 'manageFinance'], 'Échéances fiscales et sociales'],
  ['external-contractors', 'Prestataires externes', 'company', ['manageSuppliers'], 'Missions, livrables et règlements'],
  ['employees', 'Salariés et affectations', 'users', ['viewHR', 'manageHR'], 'Fiches des salariés et postes'],
  ['employment-contracts', 'Contrats de travail', 'document', ['manageHR'], 'Contrats, statuts et échéances'],
  ['salaries', 'Salaires et avantages', 'wallet', ['manageHR'], 'Rémunérations et avantages'],
  ['staff-planning', 'Planning de l’équipe', 'calendar', ['viewHR', 'manageHR'], 'Horaires et temps de travail'],
  ['leave', 'Absences et congés', 'calendar', ['viewHR', 'manageHR'], 'Demandes, absences et congés'],
  ['payroll', 'Préparation de la paie', 'wallet', ['manageHR'], 'Éléments mensuels et export de paie'],
  ['employer-france', 'Obligations de l’employeur', 'shield', ['viewHR', 'manageHR'], 'Formalités et prévention'],
  ['hr-documents', 'Documents RH', 'document', ['manageHR'], 'Pièces et justificatifs RH'],
  ['employee-arrival', 'Arrivées', 'users', ['viewHR', 'manageHR'], 'Étapes à suivre à l’embauche'],
  ['employee-departure', 'Départs', 'archive', ['viewHR', 'manageHR'], 'Étapes à suivre au départ']
].map(([id, title, icon, permissions, summary]) => ({ id, title, icon, permissions, summary }));
