# Karaokay

Karaoke hemma på TV:n, med mobilerna som mikrofoner. Sök upp en låt på YouTube, så tar spelet bort sången, letar fram melodi, ackord och text och ger poäng i procent för rätt ton och takt. Egna toner som passar ger stilpoäng. Sjung solo eller i duett, med upp till åtta i rummet.

*Karaokay is a self-hosted karaoke scoring game. The interface is in Swedish.*

## Välj hur du vill köra

| | Passar för | Du behöver |
| --- | --- | --- |
| [**Hemma**](#hemma-på-en-dator) | Att prova, eller spela på samma wifi | En dator |
| [**Egen server**](#egen-server) | Att spela var som helst, och med Chromecast | En Linux-server och en adress |

Spelet har två delar: en liten **server** som alla ansluter till, och en eller flera **analysdatorer** som gör i ordning nya låtar. Servern klarar sig på en billig VPS. Analysdatorn är en vanlig Windows-dator, helst med Nvidia-kort. De kan vara samma dator.

## Hemma på en dator

1. Öppna **PowerShell** från startmenyn i Windows.
2. Klistra in raden och tryck Enter:

   ```powershell
   irm https://raw.githubusercontent.com/nattgud/karaokay/main/install.ps1 | iex
   ```

3. Välj var servern och låtbiblioteket ska ligga, eller tryck Enter två gånger.

Spelet öppnas i webbläsaren och får en genväg på skrivbordet. Öppna `http://localhost:3200/?tv` på skärmen alla ser och skanna QR-koden med mobilen. Mobilen varnar för certifikatet första gången, eftersom datorn har skapat det själv. Mikrofonen kräver https, så gå vidare ändå.

[Koppla sedan en analysdator](#koppla-en-analysdator) för att lägga till låtar. Det kan vara samma dator.

<details><summary>Mac och Linux</summary>

Installera [Node.js](https://nodejs.org) (LTS), [ladda ner Karaokay](https://github.com/nattgud/karaokay/archive/refs/heads/main.zip), packa upp och kör `npm install` och `npm start` i mappen. Sätt `SONGS_DIR` om låtarna ska ligga någon annanstans.
</details>

## Egen server

1. Låt en adress, till exempel `karaoke.example.com`, peka på servern.
2. Logga in på servern och kör:

   ```
   curl -fsSL https://raw.githubusercontent.com/nattgud/karaokay/main/install.sh | sh
   ```

3. Svara på frågorna. Du väljer var servern och låtbiblioteket ska ligga. Skriptet installerar det som behövs, skaffar https-certifikat och visar adress och lösenord.

<details><summary>Egen webbserver</summary>

Används port 80 eller 443 redan startar bara spelet, på `127.0.0.1:3200` eller nästa lediga port. Skicka trafiken dit. I nginx:

```nginx
location / {
    proxy_pass http://127.0.0.1:3200;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 3600s;
    client_max_body_size 160m;
}
```

Ska spelet ligga i en undermapp, till exempel `/karaokay/`, lägger du till `proxy_set_header X-Karaokay-Path /karaokay;` och ett snedstreck sist i `proxy_pass`.
</details>

## Uppdatera, flytta och avinstallera

| Del | Uppdatera | Flytta | Avinstallera |
| --- | --- | --- | --- |
| **Server i Windows** | Kör raden igen, tryck Enter | Kör raden igen, välj **F** för låtbiblioteket | **Installerade appar** i Windows: Karaokay (server) |
| **Server i Linux** | Kör raden igen, tryck Enter | Kör raden igen, välj **F** för låtbiblioteket | Kör raden igen, välj **A** |
| **Analysdator** | Sker av sig självt | Avinstallera och koppla den igen | **Installerade appar** i Windows: Karaokay (analysdator) |

När du avinstallerar servern får du välja om låtarna ska vara kvar. Välj samma låtmapp om du installerar igen, så är de tillbaka.

## Adminpanelen

Öppna den från ett rum eller på `/admin.html`. Där byter du lösenord, tar bort låtar, avbryter kön, kopplar analysdatorer, stänger rum, bestämmer om gäster får lägga till låtar och rensar topplistor och inspelningar.

Glömt lösenordet? Är du fortfarande inloggad på någon dator eller mobil kan du välja ett nytt i panelen, utan det gamla. Annars ändrar du `SITE_PASSWORD` i filen `.env` i serverns mapp och kör installationsraden igen. En server hemma i Windows har inget lösenord förrän du väljer ett.

## Spelet blir bättre av sig självt

Ligger låtarna på en analysdator sparas mikrofonljudet från varje låt där, i mappen `Karaokay-inspelningar` bredvid låtarna. Det skrivs aldrig på serverns disk. När datorn är ledig lyssnar den igenom ljudet, skickar bara siffror till servern och raderar ljudet direkt. Hinner den inte lyssna raderas ljudet ändå efter två dagar.

Spelet lär sig två saker:

- **Toner:** sjunger minst två personer, i minst tre inspelningar, samma andra ton än analysen, rättas tonen.
- **Mikrofonen:** känsligheten ställs in så att rösten hörs utan att annat ljud räknas som sång.

Telefonen och TV:n visar när ljudet sparas. Varje spelare kan säga nej i sin mobil, under Inställningar. Sjunger den spelaren sparas inget från låten. Värden kan stänga av det för hela rummet. I adminpanelen, under Inställningar, stänger du av det helt, tar bort inspelningar eller låter spelet glömma det som lärts.

## Koppla en analysdator

1. Öppna **Adminpanel** och välj **Datorer**.
2. Tryck på **Koppla en dator** och kopiera raden.
3. Klistra in den i PowerShell på datorn som ska hjälpa till, och välj var programmet ska ligga.

Det är allt. Datorn hämtar det den behöver (3 till 8 GB, ingen administratör krävs), startar själv med Windows och uppdaterar sig när servern uppdateras. I adminpanelen står det om den har senaste versionen. I adminpanelen eller i ikonen vid klockan väljer du hur mycket av datorn som får användas: full fart, halv fart, låg fart eller pausad. Ikonen visar vad datorn gör, och där väljer du också om programmet ska starta med Windows. Koppla gärna flera. Varje låt går till den dator som blir klar först, med hänsyn till hur snabb och hur upptagen den är. Stängs en dator av tar en annan över.

Med ett Nvidia-kort tar en låt ett par minuter. Utan kort fungerar det, men tar längre tid. Koppla bort en dator med ✕ i samma lista.

## Låtarna på en annan dator

Har servern ont om utrymme kan ljudfilerna ligga på en analysdator. En låt tar ungefär 35 MB.

1. Öppna **Adminpanel**, **Datorer** och gå till **Var låtarna ligger**.
2. Välj dator och mapp, till exempel `D:\Karaoke`, och tryck **Spara**.

Låtarna flyttas en i taget, och ni kan spela under tiden. Servern raderar inte en fil förrän datorn har bekräftat att den kom fram hel. Nya låtar flyttas av sig själva. Låtarna blir kvar på datorn tills du tar bort dem i spelet.

- **Datorn måste vara på när ni sjunger.** Är den avstängd går låtarna inte att välja.
- **Servern lånar en kopia av de låtar som spelas**, upp till gränsen du väljer (2 GB från början). Låten hämtas när den läggs i kön.
- **Toner, texter och topplistor** ligger alltid på servern.
- **Vill du flytta igen** väljer du en annan mapp, en annan dator eller **På servern**. Gör det innan du avinstallerar programmet på datorn.
- **Det finns ingen extra säkerhetskopia.** Går disken sönder är ljudfilerna borta.

## Processorgruppen

Servrar som är med hjälper varandra att göra i ordning låtar. Du väljer själv vid installationen eller under **Analysdatorer**.

- Du får hjälp när inga egna datorer är igång. Du behöver alltså ingen egen analysdator för att börja.
- Dina datorer hjälper andra när de är lediga. Dina egna låtar går alltid först, och du kan undanta enskilda datorer.
- Datorn som hjälper hämtar låten från YouTube via sitt eget nät.
- Bara YouTube-id, låtens titel och sökord skickas. Filer som ni laddar upp, namn, röster och resultat lämnar aldrig din server.
- Varje server får göra 40 låtar per dygn. Navet sparar inte låtarna.

Navet är som standard `https://anderssondavid.se/karaokay`. Vill du ha en egen grupp startar du en server med `GROUP_HUB=1` och anger dess adress i `GROUP_URL` på de andra.

## Öva eller tävla

Värden väljer läge överst på mobilen. **Öva** är fri sång med en gemensam kö, ensam eller i duett. I **Tävling** turas alla om, samlar poäng och får en vinnare på prispallen.

- **Låtar per spelare:** 1, 2, 3 eller 5. Alla sjunger en låt per runda, och den som leder sjunger sist.
- **Vilka låtar:** slumpa bland alla, slumpa från en eller flera genrer, eller låt var och en välja sina egna. Låtar som inte sjungits i en tidigare tävling i rummet kommer först.
- **Poäng:** låtarnas poäng läggs ihop, se [Poängen](#poängen). Alla kan välja en nivå som passar.
- **Byt låt** går en gång per slumpad låt. Värden kan hoppa över en låt (0 poäng). En avbruten låt sjungs om.

## Spela själv på telefonen

Ingen TV behövs. Tryck på **Spela själv på telefonen** när du startar, eller i rummet innan någon TV är med. Musiken, texten och tonerna kommer då i telefonen, som också är mikrofon.

- **Hörlurar** ger säkrast poäng. Synken mäts då på din egen sång, även för trådlösa hörlurar, och det du redan sjungit räknas om med rätt tid.
- **Ställ in synken** om bilden kommer före eller efter musiken: tryck i takt med tolv klick, så vet spelet hur sent ljudet hörs i just dina hörlurar eller högtalare. Utan inställning räknar spelet ut det själv.
- **Utan hörlurar** räknar spelet bort musiken som på TV:n. Sänk volymen så att telefonen hör dig bättre än musiken.
- Samma poäng, nivåer och topplista som på TV:n. Tävling kräver en TV.
- Öppnas en TV i rummet tar den över. Mitt i en låt får den vänta.

## Byt tonart

Passar låten inte rösten väljer du en annan tonart i kön, upp till sex halvtoner högre eller lägre. Datorn där låten ligger gör en kopia: trummorna lämnas orörda och resten av musiken och sången flyttas. Det tar ungefär en minut, och görs i förväg medan andra sjunger. Tonerna på skärmen flyttas med. Kopiorna raderas efter ett dygn.

Knappen Hitta min tonart under valet föreslår en tonart. Man säger ett långt, avslappnat Aah, och spelet jämför tonen med låtens toner. De flesta sjunger bekvämast en bit över sin viloton, ungefär fem halvtoner, så förslaget är en bra början men inget facit. Ljudet stannar i telefonen, som bara minns tonen.

Valet stängs av i adminpanelen, under Inställningar. Vill du ta bort funktionen helt ligger den i `server/keys.js`, `analyzer/pitch.py` och `analyzer/stretch.py`. Väntar någon på en tonart pausar analysen av nya låtar en kort stund. Låten går att starta först när tonarten är klar.

## Dela på mobiler

Alla behöver inte en egen mobil. En räcker till hela sällskapet.

- **Lägg till spelare** under **I rummet** med bara ett namn. De får egen färg, nivå och poäng.
- **Bluetooth-mikrofon eller ljudkort**: koppla in den i telefonen eller datorn och tryck på **Använd en extern mikrofon**. Välj den i listan, så kommer spelet ihåg den. Ett ljudkort som kopplas in i lobbyn väljs av sig självt. Dras mikrofonen ur fortsätter telefonens egen.
- **Välj mobil** under **Vem sjunger i vilken mobil?** när flera mobiler är med. Den som har en mobil nära kan också trycka på **Använd den här mobilen** på den.
- **Duett i en mobil** går bra. Vid gemensamma rader hör spelet bara en röst i taget, så två mobiler ger rättvisare poäng.
- **Tar någon fram sin egen mobil** och går med under samma namn, tar den över spelarens plats och poäng.

## Funktioner

- Sök på YouTube från mobilen eller ladda upp en fil. Välj en version med sång. Varje träff visar kanal, längd, visningar och om det är till exempel en livespelning eller karaokeversion. Tryck på Lyssna för att höra den innan du väljer. Videor med åldersgräns går inte att hämta och visas därför inte.
- Melodin mäts med två oberoende metoder, [RMVPE](https://github.com/Dream-High/RMVPE) och [SwiftF0](https://github.com/lars76/swift-f0). Bara toner som båda hör ger poäng.
- Sångtext från [LRCLIB](https://lrclib.net) (gratis, ingen nyckel). Artist och titel skickas dit. Texten tidsätts ord för ord med det Whisper hör i låten, och finns ingen text som stämmer används Whispers egen. Flera utgåvor av texten jämförs, och den som täcker mest av sången vinner. Det som hörs tydligt men saknas i texten läggs till.
- Spara din egen sång: tryck **Spara din sång** efter låten. Mobilen blandar din röst med musiken till en ljudfil som du kan lyssna på, spara eller dela. Det går i tio minuter. Rösten finns bara i mobilens minne och skickas ingenstans för det här.
- Vers, refräng och mellanspel märks ut på TV:ns tidslinje. Refrängen är det stycke som kommer tillbaka. Går det inte att avgöra säkert visas ingen markör.
- Under Köa låt finns allt som går att sjunga direkt. Visa alla på en gång, eller öppna en genre, ett tema eller en artist. Artister står i bokstavsordning med en sida för varje bokstav (The Beatles ligger på B), och låtar utan artist samlas under **Okänd**. Stora och små bokstäver skiljer inte artister. Annars kommer det mest populära först.
- Lyssna-knappen till vänster på varje låt spelar upp den innan du väljer: videon eller filen för låtar i spelet, och ett smakprov på en halv minut från Deezer för nya låtar (gratis, utan nyckel; bara artist och titel skickas).
- Solo eller duett. I en duett turas sångarna om och sjunger refrängen ihop. Vem som sjunger vilken rad går att ändra i redigeraren.
- Låtkö som alla kan fylla på, tre svårighetsgrader, topplista per låt och kvällens ställning.
- Bläddra under Hämta låtar: välj genre, tema, årtionde eller språk, eller skriv en artist, en låt eller en stämning. Listorna byggs av det som flest öppna spellistor hos Deezer är överens om (gratis, utan nyckel; bara sökordet skickas).
- Färdiga toner: för nästan 800 låtar är melodi och text redan skrivna för hand (öppna UltraStar-samlingar på GitHub, hämtas automatiskt). De används av sig själva när en sådan låt läggs till, om de stämmer med sången.
- Spotify-spellista: klistra in länken till en offentlig spellista. Tryck på en låt när någon vill sjunga den, så hittar spelet samma version på YouTube, live eller studio. Låtarna visas 20 per sida. De första 100 låtarna visas direkt. Är listan längre bläddrar en analysdator igenom resten på Spotifys öppna sida, i en osynlig Edge eller Chrome, och de dyker upp inom en minut. Inget Spotify-konto behövs. Går det inte försöker spelet igen av sig självt. Högst 3000 låtar per lista.
- Lägg till en hel mapp från en dator: välj en mapp med ljudfiler, gärna med UltraStar-filer bredvid. Spelet parar ihop dem, hoppar över det som redan finns och gör i ordning låtarna en efter en.
- Egna filer får artist, titel och genre från filens metadata. Saknas den gäller filnamnet, helst `Artist - Titel`. Saknas artisten gissas ingen: låten hamnar under **Okänd** tills du fyller i den. Genren hämtas i första hand från nätet.
- Artisten hämtas från Spotify, med högst en sökning per låt på den vanliga söksidan (ingen nyckel; bara artist och titel skickas). Den som laddade upp klippet räknas aldrig som artist. Går det inte att veta vem som sjunger hamnar låten under **Okänd**.
- Innan en låt analyseras jämförs ljudet med låten på skiva (smakprov från Deezer, gratis, ingen nyckel). Är klippet live eller en annan inspelning prövas nästa klipp. I adminpanelen under Låtar ser du hur säker matchningen är. Filtrera på matchning för att bara se dem som inte är säkra. Där kan du lyssna, godkänna, välja rätt klipp själv eller låta programmet byta till studioversionen. Är en annan version vald, till exempel live, är det den som gäller.
- Fel klipp? Tryck på ⋯ vid låten och välj **Välj YouTube-klipp**. Sök eller klistra in en länk, så analyseras låten på nytt och ersätter den gamla. I listorna väljer ⋯ klipp innan låten hämtas. Uppladdade filer matchas aldrig mot YouTube.
- Titel, artist och genre går att ändra: tryck på ⋯ vid låten och välj **Ändra uppgifter**, eller ändra dem i redigeraren. Genren **Automatisk** låter spelet välja.
- Egen låttext: tryck på ⋯ vid låten och välj **Klistra in text**. Hela texten synkas med sången, ord för ord, efter det som hördes i låten. Analysdatorn behöver inte vara igång. Rubriker som [Refräng] och tidsstämplar i texten förstås. Rader som inte hördes placeras där det sjungs och får en gul kant i redigeraren, om texten klistras in där.
- UltraStar-filer (.txt): läs in en färdig melodi med text i redigeraren. Filen passas in mot sången, även om den är gjord för en annan video eller tonart.
- Redigerare för melodi, ackord, tonart och text: tryck på ⋯ vid låten och välj Redigera. Tonerna fäster mot takten, och bilden går att zooma i bredd och höjd, även med två fingrar. Färgen visar hur säker analysen är på varje ton. Troliga fel letas upp automatiskt och går att rätta med ett tryck. Verktygen rättar tonhöjd, start och slut, takt och tonart i hela låten eller i det markerade, gör toner av sången och kopierar en rättad refräng till alla ställen med samma text. Originalet sparas som `original.json` i låtens mapp. Uppspelningen går att sakta ner till 75, 50 eller 35 % med samma tonhöjd, så att det är lättare att placera tonerna.
- Flera versioner av samma låt: körversion, live, akustisk, remix och liknande ligger bredvid originalet, med versionen i namnet. Tryck på ⋯ vid en låt och välj **Andra versioner** för att hitta fler.

## Utveckla

`npm test` kör testerna för det som har ändrats sedan de senast gick igenom, och `npm test -- --all` kör alla. Vill du köra analysen direkt från projektmappen:

```
py -3.13 -m venv analyzer/.venv
analyzer/.venv/Scripts/python -m pip install torch==2.7.1 torchaudio==2.7.1 --index-url https://download.pytorch.org/whl/cu128
analyzer/.venv/Scripts/python -m pip install -r analyzer/requirements.txt
```


## Poängen

Varje låt ger en enda poäng, samma i övning, tävling och på topplistan:

**procent rätt × 100, plus högst 30 % bonus, gånger nivån** (Lätt 1, Medel 1,3, Svår 1,7)

Hela låten rätt på Lätt är alltså 10 000 poäng. Bonusen räknas på det man prickar: den som sjunger halva låten rätt kan få halva bonusen.

- **100 %** är hela sången prickad: rätt ton (tre fjärdedelar) och rätt takt (en fjärdedel), ton för ton. Oktaven spelar ingen roll: sjung med mörkare eller ljusare röst än originalet om du vill.
- **Vibrato** bedöms efter sin mitt, så det drar aldrig ner poängen. På rätt ton, i toner på minst en halv sekund och efter den första fjärdedelen, ger det bonus (högst ungefär 6 %).
- **Originalsångarens vibrato** slätas ut på samma sätt, så att en skakande ton blir en enda ton i mitten. Det görs när låten laddas och gäller även låtar som redan är analyserade.
- **Tonfönstret** på TV:n glider upp och ner med melodin, och linjer mellan tonerna visar om nästa ton är högre eller lägre.
- **Taktmätaren** på sångarens kort visar om du ligger före, i eller efter takten. Linjen på tonbanan slår i takt med musiken, och efter en paus krymper en ring in mot den ton där du ska börja.
- **Verser och refränger** får egna procent på tidslinjen, när spelet är säkert på var de är.
- **Freestyle** ger bonus för egna toner som passar ackordet (mest) eller skalan (mindre). De ska ligga minst drygt ett helt tonsteg från melodin, annars räknas de som falska.
- **Fritt fram:** i intron, solon och uppehåll på minst 2,5 sekunder får du hitta på vad du vill. TV:n visar det, och ackordets toner lyser gult. Det räknas när rösten hörs tydligt, och bara ihop med låten: den som inte sjunger melodin alls får ingen bonus.
- Egna toner och slingor mitt i sången kan ersätta melodins, om melodin sjungs runt omkring. Samma egna ton om och om igen tappar i värde.
- Takten följer med när tempot ändras under låten. En modell på analysdatorn hör taktslagen ([Beat This](https://github.com/CPJKU/beat_this) av Foscarin, Schlüter och Widmer, MIT, 78 MB, hämtas en gång). Den tar bara över i låtar där tempot verkligen ändras. Äldre låtar kontrolleras i bakgrunden när datorn är ledig, om den har ett Nvidia-kort.
- Melodin följer huvudsångaren, inte kören. En AI-modell på analysdatorn skiljer dem åt ([karaoke_bs_roformer](https://huggingface.co/anvuew/karaoke_bs_roformer) av anvuew, GPL-3.0, 204 MB, hämtas en gång). Där kören sjunger texten och sångaren är tyst gäller kören. Kräver ett Nvidia-grafikkort, annars används den vanliga analysen. Äldre låtar som ligger på en analysdator räknas om av sig själva när datorn är ledig, ungefär en minut per låt. Toner som ändrats i redigeraren rörs inte.
- Toner som analysen är osäker på syns svagt och räknas inte.
- Brus i melodin rensas bort: korta toner för sig själva, toner utan sång och hopp långt från melodin. Den som sjunger som på skivan har alltid rätt.
- Melodin felrättas med musikteori: en ton som hamnat en halvton snett rättas efter tonarten, ackordet, låtens vanligaste toner och grannarna. Toner utanför tonarten som sjungs ofta får vara kvar, liksom det som ändrats i redigeraren. Små hål mellan tonerna fylls. Starttiderna rörs inte, för sångare följer sällan taktens rutnät.

| | Lätt | Medel | Svår |
| --- | --- | --- | --- |
| Melodin på TV:n | Få, långa toner | Lagom många | Nästan alla |
| Full poäng, högst så här fel | 0,4 halvton | 0,2 halvton | 0,18 halvton |
| Ingen poäng från | 1,5 halvtoner | 0,8 halvton | 0,5 halvton |
| Full poäng för takten | 0,18 s fel | 0,12 s fel | 0,07 s fel |
| Så mycket av tonen måste höras | 55 % | 60 % | 70 % |
| Luckor i ljudet som fylls i | 0,2 s | 0,14 s | 0,08 s |

Nivåerna är inställda efter en riktig inspelning, där drygt en tredjedel av tonerna var mer eller mindre falska: omkring 90 % på Lätt, 70 på Medel och 50 på Svår.

**Growl, skrik, rap och tal** har ingen ton att pricka. Spelet känner av sådana rader och visar dem som kantiga block märkta "I takt". Där ger det poäng att rösten slår till samtidigt som originalsångarens (sju tiondelar) och att den hålls (tre tiondelar). Vilken ton du har spelar ingen roll. Rösten måste höras klart starkare än TV:n gör i mobilen. Spelet mäter det i uppehållen, så den som är tyst får nästan ingenting.

I en duett bestämmer den lättaste nivån melodin. Hur strängt den bedöms är var och ens egen nivå.

Ackorden kommer från [ChordMini](https://github.com/ptnghia-j/ChordMini) (MIT, 17 MB, hämtas en gång) och tonarten jämförs med MusicBrainz och AcousticBrainz (gratis, ingen nyckel). Artist och titel skickas dit. Är tjänsterna nere avgör ljudet. Låtar från äldre versioner behöver analyseras om: tryck på ⋯ och välj Analysera om.

## Teman, genrer och popularitet

Servern hämtar genre, årtal och popularitet från Deezer och iTunes (gratis, ingen nyckel). Artist och titel skickas dit. Ett tema är låtar som minst två olika spellistor med det namnet är överens om. Ombytta och felstavade namn rättas, men inte det du själv har ändrat i redigeraren. Uppgifterna förnyas var trettionde dag.

## Så är det byggt

| Fil | Innehåll |
| --- | --- |
| `server/dsp` | Ljudkedjan: kalibrering, borträkning av TV-ljudet, tonhöjd. Gränserna i `voice.js` och `singer.js` är framtagna med originalsången i riktiga låtar som provsångare |
| `server/catalog.js` | Genre, teman och popularitet |
| `server/score.js` | Poängreglerna |
| `server/match.js` | En låt: jämför sångarna och stoppar överhörning |
| `server/rooms.js` | Rum och spelets förlopp |
| `server/library.js`, `server/scores.js` | Låtbiblioteket och topplistorna |
| `server/jobs.js`, `server/computers.js` | Jobbkön, valet av dator och kopplingen av nya datorer |
| `server/group.js` | Processorgruppen |
| `analyzer/` | Sökning, hämtning och låtanalys. Ansluter ut till servern. `install.ps1` är raden man klistrar in. |
| `public/` | Mobil- och TV-vyn, och redigeraren |

TV:n spelar ett svagt klockspel före låten. Servern letar upp det i varje mobils ljud och mäter fördröjningen (upp till 1,6 sekunder) och hur starkt TV:n hörs. Hörs det inte mäts musiken i stället. Bilden på TV:n väntar lika länge som ljudet, så att noterna, sångarens linje och musiken följs åt. Den uppmätta tiden innehåller även mobilens mikrofon, så den dras bort: mobilen spelar två korta svep första gången mikrofonen slås på och mäter sig själv (`public/js/gauge.js`). TV:ns egen tid för att visa bilden går inte att mäta och uppskattas till 0,05 sekunder. Stämmer det inte trycker värden på **för tidigt** eller **för sent** i mobilen under låten. Mobilen minns det för den sortens TV. Efter varje låt skriver servern en rad i loggen som börjar med `Synk:`. Där står också hur stor del av rösten som kom fram. Hinner en telefon inte med växer dess ljudbuffert av sig själv (`BUFFER` i `public/js/mic.js`), annars hackar rösten.

## Testa

```
npm test                                  # det som har ändrats: ljudkedjan i ett simulerat rum, och hela flödet över nätet
npm test -- --all                         # alla tester
node tools/song-check.mjs <låt-id>        # låter originalsångaren sjunga en analyserad låt
node tools/test-score.mjs [låt-id]         # testar poängreglerna och kända sätt att fuska
node tools/replay.mjs <mapp>   # räknar om poängen för en inspelning i Karaokay-inspelningar
node tools/latency.mjs 256 2               # mäter tiden från röst till TV med två sångare
```

## Publicera från Windows

`deploy.ps1` skickar projektet från en Windows-dator till en server som redan har Docker och nginx.

1. Kopiera `deploy.example.json` till `deploy.json` och fyll i server, domän och ett lösenord för spelet. `workerKey` skapas automatiskt.
2. Prova utan att röra servern: `.\deploy.ps1 -DryRun`
3. Publicera: `.\deploy.ps1`
   Med `listing` ifyllt (`…/public_html/karaokay`) syns spelet också på en sida som listar mappar med ett manifest.
4. Första gången: lägg till raden `include /etc/nginx/snippets/karaokay.conf;` i domänens server-block, om skriptet ber om det.
5. Koppla en analysdator i spelet, se ovan.

Låtar och topplistor ligger i `<stack>/data` och rörs aldrig av skriptet. Den som skannar QR-koden kommer in i rummet utan lösenord, men kan inte redigera eller ta bort låtar.

Chromecast: öppna spelet i Chrome på Android eller dator och tryck på "Visa på TV med Chromecast". iPhone kan inte starta TV:n men kan vara med och sjunga.
