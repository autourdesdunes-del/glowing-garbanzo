-- Correction de prix : "Transfert aéroport - Le Caire" passe de 20 € à 30 €
-- en voiture (jusqu'à 3 personnes). Demande Mélanie, 2026-12-12.
-- Ligne ciblée : transfert_tarifs id 1dd05fa7-46be-4051-8f2e-ec9ac31f0bca
-- (catalogue_item_id 6b9b8c00-0987-4f4e-b71f-9b433ca6b42b, zone "Le Caire",
-- véhicule "Voiture (jusqu'à 3 pers.)", prix actuel 20).

update transfert_tarifs
set prix = 30
where id = '1dd05fa7-46be-4051-8f2e-ec9ac31f0bca'
  and catalogue_item_id = '6b9b8c00-0987-4f4e-b71f-9b433ca6b42b'
  and prix = 20;
