<div align="center">

<img src="docs/beocca.svg" width="64" alt="Beocca">

# Amazon ↔ Shopify Sync

**Beheer je Europese Amazon-bestellingen vanuit Shopify.**<br>Importeer orders die je zelf verzendt en deel voorraad en tracking met Amazon.

[Installatie](#4-installatie) · [Configuratie](#5-configuratie) · [Proefrun](#6-proefrun) · [Problemen oplossen](#8-problemen-oplossen)

![Node.js 22.12 of nieuwer](https://img.shields.io/badge/Node.js-22.12%2B-387638?logo=nodedotjs&logoColor=white) ![Amazon SP-API EU](https://img.shields.io/badge/Amazon-SP--API_EU-E47911) ![Shopify Admin GraphQL](https://img.shields.io/badge/Shopify-Admin_GraphQL-527A23?logo=shopify&logoColor=white) [![Licentie MIT](https://img.shields.io/badge/Licentie-MIT-557536)](LICENSE)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/sync-donker.png">
  <img src="docs/sync.png" alt="Bestellingen gaan van Amazon naar Shopify. Voorraad en verzendgegevens gaan terug naar Amazon." width="100%">
</picture>

</div>

## Inhoudsopgave

| Kennismaken | Aan de slag | Naslag |
|---|---|---|
| [1. Werking](#1-werking) | [4. Installatie](#4-installatie) | [7. Live draaien](#7-live-draaien) |
| [2. Praktijkvoorbeeld](#2-praktijkvoorbeeld) | [5. Configuratie](#5-configuratie) | [8. Problemen oplossen](#8-problemen-oplossen) |
| [3. Projectstructuur](#3-projectstructuur) | [6. Proefrun](#6-proefrun) | [9. Bijdragen](#9-bijdragen) |

---

## 1. Werking

De koppeling gebruikt de Europese **Selling Partner API**. Je kiest zelf de markten. De voorraadberekening gaat ervan uit dat je dezelfde artikelen vanuit één gedeelde voorraad verkoopt.

| Onderdeel | Wat gebeurt er? |
|---|---|
| Bestellingen | Leest via de [Orders API](https://developer-docs.amazon.com/sp-api/docs/orders-api-migration-guide) tot 30 dagen terug. Alleen verkopersorders komen in aanmerking. FBA valt buiten de import. |
| Artikelen | Combineert de EAN’s van dezelfde SKU en ASIN over de gekozen markten. Een barcode of Shopify-SKU kan een variant aanwijzen. Er moet precies één actieve match zijn. |
| Voorraad | Neemt bestaande aanbiedingen met één `DEFAULT`-kanaal mee. De sync valideert de wijziging bij Amazon en past alleen de hoeveelheid binnen de kanaalinstellingen aan. |
| Pakketten | Gebruikt bij elke [verzendbevestiging](https://developer-docs.amazon.com/sp-api/docs/confirm-the-shipment-status) een vast pakketnummer per Shopify-fulfillment. |

## 2. Praktijkvoorbeeld

Je verkoopt dezelfde rugzak in Nederland en Duitsland. Shopify toont **12 stuks** en je houdt **2 stuks** achter met `STOCK_BUFFER=2`.

| Markt | SKU | Bij Amazon | Doel |
|---|---|---:|---:|
| Nederland | `RUGZAK-01` | 8 | 10 |
| Duitsland | `RUGZAK-01` | 8 | 10 |

Het controlebestand toont twee verschillen. Omdat SKU, huidige voorraad en doel gelijk zijn, verstuurt de koppeling **één wijziging**. Amazon verwerkt die op de achtergrond. De volgende ronde controleert beide markten opnieuw. De tien stuks zijn dus dezelfde voorraad in beide landen.

### Van concept naar betaalde order

1. De sync vergelijkt het bestelnummer met het lokale register en recente Shopify-orders. Een nieuwe order met een annulering of al verzonden artikelen vraagt om handmatige controle.
2. Shopify berekent het concept. Adres, varianten, valuta en totaal moeten kloppen. Vóór het opslaan leest de sync de bestelling opnieuw.
3. De sync zoekt de klant op naam en adres, maakt zo nodig een klant aan en rondt het concept af. De order wordt als betaald geregistreerd. Er volgt geen nieuwe incasso.
4. De order krijgt `Amazon` en `Amazon-sync`. Alleen gekoppelde, betaalde orders uit deze installatie komen in aanmerking voor tracking. Na volledige bevestiging volgt `Amazon-verzonden`.

De controles op bestaande Shopify-referenties en zendingen kijken 60 dagen terug. Retouren, annuleringen en terugbetalingen handel je zelf af. De koppeling koopt geen verzendlabels.

## 3. Projectstructuur

| Bestand | Verantwoordelijkheid |
|---|---|
| [index.js](index.js) | Taken uitvoeren, gelijktijdige runs voorkomen en voortgang bewaren |
| [market.js](market.js) | Amazon authenticeren, orders en aanbiedingen lezen, voorraad en tracking terugsturen |
| [shopify.js](shopify.js) | Varianten, klanten, concepten, betalingen en fulfillments |
| [common.js](common.js) | Artikelmatching, invoercontroles en API-verzoeken |
| [stock.js](stock.js) | Doelvoorraad, verschillen en grenswaarden voor goedkeuring |
| [tracking.js](tracking.js) | Orderregels verdelen over pakketten en aantallen controleren |

## 4. Installatie

Gebruik **Node.js 22.12 of hoger**. Alle modules zitten in Node.js. Je kunt de tests zonder API-sleutels draaien.

```sh
git clone https://github.com/Beoccabags/amazon-shopify-sync.git
cd amazon-shopify-sync
npm test
umask 077
cp .env.example .env
```

Gebruik één installatie per verkoopaccount en Shopify-winkel. Zorg voor een eigen statusmap op blijvende opslag en één proces dat de voorraad naar Amazon schrijft.

## 5. Configuratie

Open de lokale kopie van [`.env.example`](.env.example) en vul je gegevens in. Laat `LIVE=false` staan tot je de proefrun hebt gecontroleerd.

### Amazon

Geef je app toegang tot verkopersorders, bezorggegevens, aanbiedingen, voorraadwijzigingen en verzendbevestigingen.

| Variabele | Waarde |
|---|---|
| `AMZ_CLIENT_ID` en `AMZ_CLIENT_SECRET` | Clientgegevens van Login with Amazon |
| `AMZ_REFRESH_TOKEN` | Refresh token voor het verkoopaccount |
| `AMZ_SELLER_ID` | Verkopersnummer |
| `MARKETS` | Marketplace-ID’s, bijvoorbeeld `A1PA6795UKMFR9,A1805IZSGTT6HS` voor Duitsland en Nederland |
| `SKU_MAP` | Optioneel JSON-object van Amazon-SKU naar Shopify-barcode |
| `SKIP_SKUS` | Kommalijst van SKU’s die buiten de catalogus blijven |

<details>
<summary><b>Wanneer gebruik je een handmatige SKU-koppeling?</b></summary>

Wijzen SKU en barcode verschillende varianten aan, controleer dan eerst de productgegevens in beide systemen. Voor een geverifieerde uitzondering kun je de barcode expliciet instellen.

```dotenv
SKU_MAP='{"RUGZAK-01":"8712345678906"}'
SKIP_SKUS=DEMO-01,DEMO-02
```

De handmatige koppeling vervangt de normale SKU- en EAN-selectie. Eén SKU met verschillende ASIN’s in meerdere markten blijft een conflict. Een uitgesloten SKU kan ook bij de orderimport ontbreken.

</details>

### Shopify en lokale instellingen

Installeer een Shopify-app met toegang tot producten en voorraad, plus lees- en schrijftoegang voor klanten, conceptbestellingen en orders. Zorg dat de app de fulfillments kan lezen. Controleer het tekstmetaveld `custom.marketplace_bestelnummer` en de verkoopvaluta per markt. De koppeling rekent geen valuta om.

| Variabele | Standaard of voorbeeld | Betekenis |
|---|---|---|
| `SHOPIFY_SHOP` | `mijn-winkel` | Winkelnaam zonder protocol of pad |
| `SHOPIFY_CLIENT_ID` en `SHOPIFY_CLIENT_SECRET` | verplicht | Gegevens voor de OAuth client-credentials-flow |
| `LIVE` | `false` | Alleen de letterlijke waarde `true` activeert schrijven |
| `STATE_DIR` | `.state` | Map voor de voortgang, controlebestanden en procesvergrendeling |
| `STOCK_BUFFER` | `0` | Aantal stuks dat je achterhoudt |
| `STOCK_MAX` | `999` | Bovengrens per aanbieding |
| `REVIEW_HASH` | leeg | Eenmalige goedkeuring voor één gecontroleerde lijst met wijzigingen |

## 6. Proefrun

```sh
npm run dry-run
```

Deze opdracht leest beide API’s en laat Shopify zo nodig een concept doorrekenen. De proefrun slaat geen order op en verstuurt geen voorraad of tracking. `--dry-run` heeft voorrang op `LIVE=true`.

- **Terminal** — Controleer `live: false` en `errors: 0`. `planned` telt voorgenomen voorraadwijzigingen. `created`, `shipments` en `updates` tellen uitgevoerde acties en blijven tijdens de proefrun nul.
- **Controlebestand** — Open `.state/review.json`. In `skipped` staan overgeslagen aanbiedingen. Elke regel van `changes` bevat achtereenvolgens markt, aanbiedingssleutel, Shopify-variant, huidige voorraad en doelvoorraad.

```json
["A1805IZSGTT6HS", "RUGZAK-01", "gid://shopify/ProductVariant/123", 8, 10]
```

De berekening gebruikt de totale voorraad van de variant over alle Shopify-locaties, min de buffer, met nul als ondergrens en `STOCK_MAX` als bovengrens. De variant moet voorraadbeheer hebben.

> [!IMPORTANT]
> Een verschil van meer dan 20 stuks op één aanbieding of meer wijzigingen dan `max(8, floor(aantal aanbiedingen / 3))` blokkeert de update. Controleer alle regels. Alleen als de hele lijst klopt, kopieer je de exacte `hash` uit `review.json` voor één run naar `REVIEW_HASH`. Verwijder de waarde direct daarna.

## 7. Live draaien

Zet `LIVE=true` zodra de gegevens kloppen. Begin met een losse taak als je het resultaat per stap wilt controleren.

| Opdracht | Gedrag |
|---|---|
| `npm run sync:orders` | Nieuwe bestellingen importeren |
| `npm run sync:tracking` | Pakketten melden, met één vervoerder en één trackingnummer per fulfillment |
| `npm run sync:stock` | Direct vergelijken en waar toegestaan voorraad bijwerken |
| `npm run sync` | Orders, tracking en daarna zo nodig voorraad verwerken |

De gecombineerde taak vergelijkt voorraad bij een gewijzigde invoer, na een eerdere wijziging en dagelijks vanaf 06.00 uur lokale tijd. Bij openstaande orderproblemen kan de voorraadtaak wachten. Bij een bestelling in afwachting of een annuleringsverzoek mag een batch alleen verlagingen bevatten.

<details>
<summary><b>Automatiseren met cron of launchd</b></summary>

Plan bijvoorbeeld elke vijf minuten één run. Gebruik absolute paden, zet `STATE_DIR` in het privéconfiguratiebestand en geef alleen het procesaccount toegang. Een LaunchAgent draait binnen de gebruikerssessie.

```sh
/absoluut/pad/node --env-file=/prive/sync.env /absoluut/pad/index.js all
```

`run.lock` voorkomt overlap binnen dezelfde statusmap. Bewaar `state.json` bij een herstart, verhuizing of update. Dit bestand bevat de orderkoppelingen en eerdere verzendpogingen.

</details>

## 8. Problemen oplossen

| Signaal | Wat controleer je? |
|---|---|
| `incomplete recipient` | Controleer de beschikbaarheid van beschermde bezorggegevens voor de Amazon-app. |
| `conflicting SKU across markets` | Vergelijk de ASIN per markt voor dezelfde SKU. |
| `stock preview rejected` | Controleer de listing en het `DEFAULT`-voorraadkanaal voordat je opnieuw probeert. |
| `missing or ambiguous variant` | Controleer of precies één actieve variant past. |
| `Shopify total mismatch` | Vergelijk verkoopprijzen, kortingen, verzendkosten en valuta met het Shopify-concept. |
| `missing or ambiguous tracking` | Zorg voor één trackingcode en vervoerder per pakket. Controleer of de orderregels nog `_marketplace_line` bevatten. |
| `stock held after order issue` | Los de eerdere fout op en controleer of alle open orders zijn verwerkt. Een goedkeuring heft deze blokkade niet op. |
| Geen voorraadbevestiging binnen 30 minuten | Vergelijk de aanbieding bij Amazon met `review.json`. Dezelfde open wijziging wordt niet blind herhaald. |

**Onderbroken run?** Pauzeer de planner en controleer `state.json`, het Shopify-concept, de betaalstatus en eventuele verzendbevestigingen bij Amazon. Maak een back-up voordat je een registratie herstelt. Wis de statusmap niet. Een fout geeft exitcode 1, ook als eerdere taken al zijn geslaagd.

## 9. Bijdragen

Voeg bij een wijziging een test toe in [test/](test) en draai `npm test`. Gebruik fictieve orderregels en vermeld het verwachte resultaat. Houd `.env`, logs, statusbestanden en klantgegevens privé.

---

**Meer van Beocca** · [bol ↔ Shopify](https://github.com/Beoccabags/bol-shopify-sync) · [Kaufland ↔ Shopify](https://github.com/Beoccabags/kaufland-shopify-sync) · [Alle projecten](https://www.svendijk.com/open-source)

<sub>[MIT](LICENSE) · De logo’s verwijzen naar de betrokken merken. Dit is een onafhankelijke koppeling van [Beocca](https://www.beocca.com/).</sub>
