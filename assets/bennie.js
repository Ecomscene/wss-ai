/*
 * Werken met Bennie: het paneel.
 *
 * Een chatpaneel rechts naast de pagina waar je bent; de pagina zelf blijft
 * gewoon bruikbaar (Joey 11-12: geen venster met de pagina er nog eens in).
 * Op de voorkant kun je een stuk van de pagina aanklikken; dat gaat mee als
 * "dit" bij je vraag. Het paneel blijft open als je naar een andere pagina
 * gaat (sessionStorage) en haalt het gesprek dan opnieuw op.
 *
 * Een vraag gaat via admin-ajax naar Webshopschool; daar doet Bennie het werk
 * en dit script vraagt om de paar seconden hoe het ervoor staat. Sluit je het
 * paneel, dan werkt Bennie gewoon door: bij het opnieuw openen pakt het script
 * de lopende vraag weer op.
 *
 * Geen jQuery en geen bouwstap: dit draait ook op de voorkant van de winkel,
 * met een thema waar we niets van weten.
 */
(function () {
	'use strict';

	var W = window.wssBennie;
	if (!W) {
		return;
	}

	var staat = {
		open: false,
		geladen: false,
		lopend: null,
		gewijzigd: false,
		bezigSinds: 0,
		klok: null,
		bron: 0,
		beeldBezig: false,
		kiezen: false,
		element: null
	};
	var OPEN = 'wssBennieOpen';
	var el = {};

	/* ---------------- kleine hulpjes ---------------- */

	function maak(tag, klas, tekst) {
		var e = document.createElement(tag);
		if (klas) {
			e.className = klas;
		}
		if (tekst !== undefined && tekst !== null) {
			e.textContent = tekst;
		}
		return e;
	}

	function vraag(actie, velden) {
		var data = new FormData();
		data.append('action', 'wss_ai_bennie_' + actie);
		data.append('nonce', W.nonce);
		Object.keys(velden || {}).forEach(function (k) {
			var v = velden[k];
			if (Array.isArray(v)) {
				v.forEach(function (x) { data.append(k + '[]', x); });
			} else {
				data.append(k, v);
			}
		});
		return fetch(W.ajax, { method: 'POST', body: data, credentials: 'same-origin' })
			.then(function (r) { return r.json().catch(function () { return { success: false, data: { error: 'Er kwam een onverwacht antwoord terug.' } }; }); })
			.catch(function () { return { success: false, data: { error: 'Geen verbinding. Probeer het zo nog eens.', tijdelijk: true } }; });
	}

	/* Tekst met regels en klikbare adressen, zonder HTML van buiten. */
	function vulTekst(doel, tekst) {
		var delen = String(tekst || '').split(/(https?:\/\/[^\s<>"')]+)/g);
		delen.forEach(function (deel, i) {
			if (i % 2 === 1) {
				var a = maak('a', '', deel);
				a.href = deel;
				a.target = '_blank';
				a.rel = 'noopener';
				doel.appendChild(a);
			} else if (deel) {
				doel.appendChild(document.createTextNode(deel));
			}
		});
	}

	function tijdVan(iso) {
		var d = new Date(iso);
		if (isNaN(d.getTime())) {
			return '';
		}
		var nu = new Date();
		var tijd = d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
		if (d.toDateString() === nu.toDateString()) {
			return tijd;
		}
		return d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' }) + ' ' + tijd;
	}

	function naarOnder() {
		el.berichten.scrollTop = el.berichten.scrollHeight;
	}

	function bericht(wie, tekst, extra) {
		extra = extra || {};
		var b = maak('div', 'wss-bennie-bericht ' + (wie === 'zij' ? 'van-haar' : 'van-bennie') + (extra.fout ? ' is-fout' : ''));
		vulTekst(b, tekst);
		var onder = [];
		if (extra.kanaal === 'whatsapp') {
			onder.push('via WhatsApp');
		}
		if (extra.op) {
			onder.push(tijdVan(extra.op));
		}
		if (onder.length) {
			b.appendChild(maak('span', 'wss-bennie-onder', onder.join(' · ')));
		}
		el.berichten.appendChild(b);
		naarOnder();
		return b;
	}

	/* ---------------- het icoon en de knop ---------------- */

	function ongelezen() {
		var gezien = W.gelezen || [];
		return (W.nieuws || []).filter(function (n) { return gezien.indexOf(n.id) === -1; });
	}

	function zetTellers() {
		var n = ongelezen().length;
		if (el.teller) {
			el.teller.textContent = n;
			el.teller.hidden = n === 0;
		}
		if (el.ballon && n === 0) {
			el.ballon.remove();
			el.ballon = null;
		}
		var balk = document.querySelector('#wp-admin-bar-wss-bennie .wss-bennie-balkteller');
		if (balk && n === 0) {
			balk.remove();
		}
	}

	function bouwKnop() {
		if (W.kant === 'beheer') {
			var knop = maak('button', 'wss-bennie-knop wss-bennie');
			knop.type = 'button';
			knop.title = 'Werken met Bennie';
			knop.setAttribute('aria-label', 'Werken met Bennie');
			knop.style.backgroundImage = 'url("' + W.avatar + '")';
			el.teller = maak('span', 'wss-bennie-teller', '0');
			knop.appendChild(el.teller);
			knop.addEventListener('click', function () { if (staat.open) { sluiten(); } else { openen(); } });
			document.body.appendChild(knop);
			el.knop = knop;

			if (ongelezen().length) {
				var ballon = maak('div', 'wss-bennie-ballon wss-bennie', 'We hebben weer wat nieuws');
				var weg = maak('button', '', '×');
				weg.type = 'button';
				weg.setAttribute('aria-label', 'Sluiten');
				weg.addEventListener('click', function (e) {
					e.stopPropagation();
					ballon.remove();
					el.ballon = null;
				});
				ballon.appendChild(weg);
				ballon.addEventListener('click', openen);
				document.body.appendChild(ballon);
				el.ballon = ballon;
			}
		}

		var balkIcoon = document.querySelector('#wp-admin-bar-wss-bennie .wss-bennie-balkicoon');
		if (balkIcoon) {
			balkIcoon.style.backgroundImage = 'url("' + W.avatar + '")';
		}
		var balkLink = document.querySelector('#wp-admin-bar-wss-bennie > a');
		if (balkLink) {
			balkLink.addEventListener('click', function (e) {
				e.preventDefault();
				if (staat.open) {
					sluiten();
				} else {
					openen();
				}
			});
		}
		zetTellers();
		/* Stond het paneel open op de vorige pagina, dan hier ook. */
		var wasOpen = false;
		try { wasOpen = sessionStorage.getItem(OPEN) === '1'; } catch (e) { /* privé venster */ }
		if (wasOpen) {
			openen();
		}
	}

	/* ---------------- het paneel ---------------- */

	function bouwVenster() {
		var p = W.pagina || {};
		var v = maak('div', 'wss-bennie-venster wss-bennie');
		v.hidden = true;
		v.setAttribute('role', 'complementary');
		v.setAttribute('aria-label', 'Werken met Bennie');

		var chat = maak('div', 'wss-bennie-chat');
		var chatkop = maak('div', 'wss-bennie-chatkop');
		var foto = maak('img', '');
		foto.src = W.avatar;
		foto.alt = '';
		chatkop.appendChild(foto);
		var titel = maak('div', 'wss-bennie-titel');
		titel.appendChild(maak('strong', '', 'Bennie'));
		el.ondertitel = maak('span', '', p.titel ? 'Bij: ' + p.titel : 'Werken met Bennie');
		titel.appendChild(el.ondertitel);
		chatkop.appendChild(titel);
		var dicht = maak('button', 'wss-bennie-ikoon', '×');
		dicht.type = 'button';
		dicht.title = 'Sluiten';
		dicht.setAttribute('aria-label', 'Sluiten');
		dicht.addEventListener('click', sluiten);
		chatkop.appendChild(dicht);
		chat.appendChild(chatkop);

		el.berichten = maak('div', 'wss-bennie-berichten');
		el.berichten.setAttribute('aria-live', 'polite');
		chat.appendChild(el.berichten);

		el.melding = maak('div', 'wss-bennie-melding');
		el.melding.hidden = true;
		chat.appendChild(el.melding);

		var invoer = maak('div', 'wss-bennie-invoer');
		el.gereedschap = maak('div', 'wss-bennie-gereedschap');
		if (W.kant === 'voorkant') {
			el.kiesKnop = maak('button', 'wss-bennie-actie', 'Klik iets aan op de pagina');
			el.kiesKnop.type = 'button';
			el.kiesKnop.title = 'Wijs aan waar je vraag over gaat';
			el.kiesKnop.addEventListener('click', function () {
				if (staat.kiezen) {
					stopKiezen();
				} else {
					startKiezen();
				}
			});
			el.gereedschap.appendChild(el.kiesKnop);
		}
		if (p.product) {
			var beeldKnop = maak('button', 'wss-bennie-actie', 'Afbeelding genereren');
			beeldKnop.type = 'button';
			beeldKnop.addEventListener('click', function () {
				el.beeldvak.hidden = !el.beeldvak.hidden;
				if (!el.beeldvak.hidden) {
					el.beeldTekst.focus();
				}
			});
			el.gereedschap.appendChild(beeldKnop);
		}
		el.gereedschap.hidden = !el.gereedschap.children.length;
		invoer.appendChild(el.gereedschap);
		el.gekozen = maak('div', 'wss-bennie-gekozen');
		el.gekozen.hidden = true;
		invoer.appendChild(el.gekozen);
		if (p.product) {
			invoer.appendChild(bouwBeeldvak(p));
		}
		var rij = maak('div', 'wss-bennie-rij');
		el.tekst = maak('textarea', '');
		el.tekst.rows = 1;
		el.tekst.placeholder = 'Wat kan ik voor je doen?';
		el.tekst.addEventListener('keydown', function (e) {
			if (e.key === 'Enter' && !e.shiftKey) {
				e.preventDefault();
				versturen();
			}
		});
		el.tekst.addEventListener('input', function () {
			el.tekst.style.height = 'auto';
			el.tekst.style.height = Math.min(180, el.tekst.scrollHeight) + 'px';
		});
		rij.appendChild(el.tekst);
		el.stuur = maak('button', 'wss-bennie-stuur', 'Verstuur');
		el.stuur.type = 'button';
		el.stuur.addEventListener('click', versturen);
		rij.appendChild(el.stuur);
		invoer.appendChild(rij);
		invoer.appendChild(maak('div', 'wss-bennie-klein', 'Bennie werkt op je live winkel, via je eigen ChatGPT. Wat je hier vraagt weet hij op WhatsApp ook.'));
		chat.appendChild(invoer);

		v.appendChild(chat);
		document.body.appendChild(v);
		el.venster = v;

		window.addEventListener('resize', function () {
			if (!staat.kiezen && staat.elementNode) {
				zetKader(staat.elementNode, 'Gekozen');
			}
		});
		document.addEventListener('keydown', function (e) {
			if (e.key === 'Escape' && staat.kiezen) {
				stopKiezen();
			}
		});
	}

	/* ---------------- iets aanklikken op de pagina ---------------- */

	function vanOns(n) {
		return !n || !n.closest || !!n.closest('.wss-bennie, #wpadminbar, .wss-bennie-kader');
	}

	function kader() {
		if (!el.kader) {
			el.kader = maak('div', 'wss-bennie-kader');
			el.kaderLabel = maak('span', '');
			el.kader.appendChild(el.kaderLabel);
			document.body.appendChild(el.kader);
		}
		return el.kader;
	}

	function zetKader(n, label) {
		var k = kader();
		if (!n) {
			k.hidden = true;
			return;
		}
		var r = n.getBoundingClientRect();
		k.hidden = false;
		k.style.top = (r.top + window.scrollY) + 'px';
		k.style.left = (r.left + window.scrollX) + 'px';
		k.style.width = r.width + 'px';
		k.style.height = r.height + 'px';
		el.kaderLabel.textContent = label || '';
		el.kaderLabel.hidden = !label;
	}

	/* Een los woord in een kop is te klein; neem het blok waar het in staat. */
	function goedDoel(n) {
		var t = n;
		while (t && t !== document.body && /^(SPAN|B|STRONG|EM|I|SMALL|SVG|PATH|USE|BR)$/i.test(t.tagName)) {
			t = t.parentElement;
		}
		return t || n;
	}

	function soortVan(n) {
		var tag = n.tagName.toLowerCase();
		if (/^h[1-6]$/.test(tag)) { return 'Kop'; }
		if (tag === 'img' || tag === 'picture') { return 'Afbeelding'; }
		if (tag === 'a' || tag === 'button') { return 'Knop of link'; }
		if (tag === 'p') { return 'Tekst'; }
		if (n.closest('.product, .type-product')) { return 'Product'; }
		var ew = n.closest('.elementor-widget');
		if (ew && ew.getAttribute('data-widget_type')) {
			return 'Blok (' + ew.getAttribute('data-widget_type').split('.')[0] + ')';
		}
		return 'Blok';
	}

	function selectorVan(n) {
		var delen = [];
		var t = n;
		while (t && t.nodeType === 1 && t !== document.body && delen.length < 6) {
			if (t.id && !/^\d/.test(t.id)) {
				delen.unshift('#' + CSS.escape(t.id));
				break;
			}
			var deel = t.tagName.toLowerCase();
			var klassen = [].filter.call(t.classList, function (c) { return !/^(is-|has-|wss-bennie)/.test(c) && c.length < 40; }).slice(0, 2);
			if (klassen.length) {
				deel += '.' + klassen.map(function (c) { return CSS.escape(c); }).join('.');
			}
			var ouder = t.parentElement;
			if (ouder) {
				var zelfde = [].filter.call(ouder.children, function (c) { return c.tagName === t.tagName; });
				if (zelfde.length > 1) {
					deel += ':nth-of-type(' + (zelfde.indexOf(t) + 1) + ')';
				}
			}
			delen.unshift(deel);
			t = ouder;
		}
		return delen.join(' > ');
	}

	function kopBij(n) {
		var h = /^H[1-6]$/.test(n.tagName) ? null : (n.closest('section, article, .elementor-section, .e-con') || document.body).querySelector('h1, h2, h3');
		return h ? h.textContent.trim().slice(0, 150) : '';
	}

	function beschrijf(n) {
		var ew = n.closest('.elementor-element[data-id]');
		var doc = n.closest('[data-elementor-id]');
		var img = n.tagName === 'IMG' ? n : n.querySelector('img');
		var a = n.closest('a');
		var tekst = (n.innerText || n.textContent || '').replace(/\s+\n/g, '\n').trim();
		return {
			soort: soortVan(n),
			tag: n.tagName.toLowerCase(),
			tekst: tekst.slice(0, 600),
			selector: selectorVan(n),
			elementor_id: ew ? ew.getAttribute('data-id') : '',
			elementor_type: ew ? (ew.getAttribute('data-widget_type') || ew.getAttribute('data-element_type') || '') : '',
			elementor_doc: doc ? parseInt(doc.getAttribute('data-elementor-id'), 10) || 0 : 0,
			beeld: img ? (img.currentSrc || img.src || '') : '',
			link: a ? a.href : '',
			kop: kopBij(n),
			html: n.outerHTML.slice(0, 1500)
		};
	}

	function opBeweeg(e) {
		var n = e.target;
		if (vanOns(n)) {
			zetKader(null);
			return;
		}
		n = goedDoel(n);
		zetKader(n, soortVan(n));
	}

	function opKlik(e) {
		var n = e.target;
		if (vanOns(n)) {
			return;
		}
		e.preventDefault();
		e.stopPropagation();
		n = goedDoel(n);
		staat.element = beschrijf(n);
		staat.elementNode = n;
		stopKiezen();
		toonGekozen();
		el.tekst.focus();
	}

	function blokkeer(e) {
		if (!vanOns(e.target)) {
			e.preventDefault();
			e.stopPropagation();
		}
	}

	function startKiezen() {
		staat.kiezen = true;
		document.documentElement.classList.add('wss-bennie-kiest');
		el.kiesKnop.textContent = 'Stop met aanwijzen';
		el.kiesKnop.classList.add('is-hoofd');
		document.addEventListener('mouseover', opBeweeg, true);
		document.addEventListener('click', opKlik, true);
		document.addEventListener('mousedown', blokkeer, true);
		document.addEventListener('submit', blokkeer, true);
	}

	function stopKiezen() {
		staat.kiezen = false;
		document.documentElement.classList.remove('wss-bennie-kiest');
		if (el.kiesKnop) {
			el.kiesKnop.textContent = 'Klik iets aan op de pagina';
			el.kiesKnop.classList.remove('is-hoofd');
		}
		document.removeEventListener('mouseover', opBeweeg, true);
		document.removeEventListener('click', opKlik, true);
		document.removeEventListener('mousedown', blokkeer, true);
		document.removeEventListener('submit', blokkeer, true);
		if (staat.elementNode && document.body.contains(staat.elementNode)) {
			zetKader(staat.elementNode, 'Gekozen');
		} else {
			zetKader(null);
		}
	}

	function toonGekozen() {
		el.gekozen.textContent = '';
		var e = staat.element;
		if (!e) {
			el.gekozen.hidden = true;
			zetKader(null);
			return;
		}
		var wat = e.soort + (e.tekst ? ': "' + e.tekst.split('\n')[0].slice(0, 60) + (e.tekst.length > 60 ? '…' : '') + '"' : '');
		el.gekozen.appendChild(maak('span', '', 'Gaat over ' + wat));
		var weg = maak('button', 'wss-bennie-ikoon', '×');
		weg.type = 'button';
		weg.title = 'Niet meer over dit stuk';
		weg.addEventListener('click', function () {
			staat.element = null;
			staat.elementNode = null;
			toonGekozen();
		});
		el.gekozen.appendChild(weg);
		el.gekozen.hidden = false;
		zetKader(staat.elementNode, 'Gekozen');
	}

	function bouwBeeldvak(p) {
		el.beeldvak = maak('div', 'wss-bennie-beeldvak');
		el.beeldvak.hidden = true;
		el.beeldvak.appendChild(maak('strong', '', 'Een nieuwe afbeelding voor dit product'));
		var fotos = p.fotos || [];
		if (fotos.length > 1) {
			el.beeldvak.appendChild(maak('div', 'wss-bennie-klein', 'Ik begin bij deze foto:'));
			var bronnen = maak('div', 'wss-bennie-bronnen');
			fotos.forEach(function (f, i) {
				var b = maak('button', 'wss-bennie-bron' + (i === 0 ? ' is-gekozen' : ''));
				b.type = 'button';
				var img = maak('img', '');
				img.src = f.klein;
				img.alt = '';
				b.appendChild(img);
				b.addEventListener('click', function () {
					staat.bron = f.id;
					[].forEach.call(bronnen.children, function (c) { c.classList.remove('is-gekozen'); });
					b.classList.add('is-gekozen');
				});
				bronnen.appendChild(b);
			});
			staat.bron = fotos[0].id;
			el.beeldvak.appendChild(bronnen);
		} else if (fotos.length === 1) {
			staat.bron = fotos[0].id;
		} else {
			el.beeldvak.appendChild(maak('div', 'wss-bennie-klein', 'Dit product heeft nog geen foto. Zet er eerst een foto bij; die gebruik ik als vertrekpunt.'));
		}
		el.beeldTekst = maak('textarea', '');
		el.beeldTekst.rows = 2;
		el.beeldTekst.placeholder = 'Bijvoorbeeld: op een houten tafel bij zacht daglicht, met een plantje op de achtergrond';
		el.beeldTekst.style.width = '100%';
		el.beeldvak.appendChild(el.beeldTekst);
		var knoppen = maak('div', 'wss-bennie-knoppen');
		el.beeldMaak = maak('button', 'wss-bennie-actie is-hoofd', 'Maak afbeelding');
		el.beeldMaak.type = 'button';
		el.beeldMaak.disabled = fotos.length === 0;
		el.beeldMaak.addEventListener('click', maakBeeld);
		knoppen.appendChild(el.beeldMaak);
		el.beeldvak.appendChild(knoppen);
		el.beeldvak.appendChild(maak('div', 'wss-bennie-klein', 'Je ziet de afbeelding eerst hier. Pas als je kiest, komt hij op je product.'));
		return el.beeldvak;
	}

	function openen() {
		if (!el.venster) {
			bouwVenster();
		}
		staat.open = true;
		el.venster.hidden = false;
		document.documentElement.classList.add('wss-bennie-open');
		try { sessionStorage.setItem(OPEN, '1'); } catch (e) { /* privé venster */ }
		if (!staat.geladen) {
			laadStand();
		}
		setTimeout(function () { el.tekst.focus(); }, 50);
	}

	function sluiten() {
		staat.open = false;
		stopKiezen();
		staat.element = null;
		staat.elementNode = null;
		toonGekozen();
		el.venster.hidden = true;
		document.documentElement.classList.remove('wss-bennie-open');
		try { sessionStorage.removeItem(OPEN); } catch (e) { /* privé venster */ }
	}

	/* ---------------- het gesprek ---------------- */

	function laadStand() {
		var laden = maak('div', 'wss-bennie-bezig', 'Even kijken wat we eerder bespraken…');
		el.berichten.appendChild(laden);
		vraag('stand').then(function (r) {
			laden.remove();
			if (!r || !r.success) {
				bericht('bennie', (r && r.data && r.data.error) || 'Ik kon het gesprek niet ophalen.', { fout: true });
				return;
			}
			staat.geladen = true;
			var d = r.data || {};
			var gesprek = d.gesprek || [];
			if (gesprek.length) {
				el.berichten.appendChild(maak('div', 'wss-bennie-scheiding', 'Eerder'));
				gesprek.forEach(function (g) {
					bericht(g.wie, g.tekst, { op: g.op, kanaal: g.kanaal });
				});
			}
			if (Array.isArray(d.nieuws)) {
				W.nieuws = d.nieuws;
			}
			toonNieuws();
			if (!d.tekst) {
				bericht('bennie', (d.uitleg || 'Je ChatGPT is nog niet gekoppeld.') + '\n' + (d.koppelUrl || W.platform), { fout: true });
				el.stuur.disabled = true;
			} else if (!gesprek.length) {
				bericht('bennie', 'Hoi' + (W.naam ? ' ' + W.naam.split(' ')[0] : '') + ', wat kan ik voor je doen? Ik zie op welke pagina je zit, dus je kunt gewoon zeggen "maak deze tekst korter" of "zet hier een banner bij".');
			}
			if (d.lopend) {
				volg(d.lopend);
			}
		});
	}

	function toonNieuws() {
		var nieuw = ongelezen();
		if (!nieuw.length) {
			return;
		}
		el.berichten.appendChild(maak('div', 'wss-bennie-scheiding', 'Nieuws van Webshopschool'));
		nieuw.forEach(function (n) {
			var b = maak('div', 'wss-bennie-bericht van-bennie wss-bennie-nieuws');
			b.appendChild(maak('strong', '', n.titel));
			vulTekst(b, n.tekst || '');
			if (n.link) {
				b.appendChild(document.createTextNode('\n'));
				var a = maak('a', '', 'Lees meer');
				a.href = n.link;
				a.target = '_blank';
				a.rel = 'noopener';
				b.appendChild(a);
			}
			if (n.datum) {
				b.appendChild(maak('span', 'wss-bennie-onder', n.datum.split('-').reverse().join('-')));
			}
			el.berichten.appendChild(b);
		});
		naarOnder();
		var ids = nieuw.map(function (n) { return n.id; });
		W.gelezen = (W.gelezen || []).concat(ids);
		zetTellers();
		vraag('gelezen', { ids: ids });
	}

	function bezig(aan) {
		el.stuur.disabled = !!aan;
		if (aan) {
			if (!el.bezig) {
				el.bezig = maak('div', 'wss-bennie-bezig');
				var stip = maak('span', 'wss-bennie-stipjes');
				stip.appendChild(maak('i'));
				stip.appendChild(maak('i'));
				stip.appendChild(maak('i'));
				el.bezig.appendChild(stip);
				el.bezigTekst = maak('span', '', 'Bennie is bezig');
				el.bezig.appendChild(el.bezigTekst);
			}
			el.berichten.appendChild(el.bezig);
			naarOnder();
		} else if (el.bezig) {
			el.bezig.remove();
		}
	}

	function tikTijd() {
		if (!el.bezigTekst || !staat.bezigSinds) {
			return;
		}
		var s = Math.round((Date.now() - staat.bezigSinds) / 1000);
		var t = s < 60 ? s + ' s' : Math.floor(s / 60) + ' min';
		el.bezigTekst.textContent = 'Bennie is bezig (' + t + ')' + (s > 45 ? '. Je mag het paneel sluiten of verder klikken, ik werk door.' : '');
	}

	function versturen() {
		var tekst = el.tekst.value.trim();
		if (!tekst || staat.lopend) {
			return;
		}
		el.tekst.value = '';
		el.tekst.style.height = 'auto';
		var pagina = Object.assign({}, W.pagina || {});
		if (staat.element) {
			pagina.element = staat.element;
		}
		bericht('zij', staat.element ? tekst + '\n(over: ' + staat.element.soort + ')' : tekst, { op: new Date().toISOString() });
		staat.bezigSinds = Date.now();
		bezig(true);
		vraag('vraag', { tekst: tekst, pagina: JSON.stringify(pagina) }).then(function (r) {
			if (r && r.success && r.data && r.data.id) {
				volg(r.data.id);
				return;
			}
			var d = (r && r.data) || {};
			if (d.lopend) {
				bericht('bennie', d.error || 'Ik ben nog bezig met je vorige vraag.', {});
				volg(d.lopend);
				return;
			}
			bezig(false);
			bericht('bennie', d.error || 'Het versturen lukte niet. Probeer het zo nog eens.', { fout: true });
		});
	}

	function volg(id) {
		staat.lopend = id;
		if (!staat.bezigSinds) {
			staat.bezigSinds = Date.now();
		}
		bezig(true);
		clearInterval(staat.klok);
		staat.klok = setInterval(tikTijd, 1000);
		var fouten = 0;
		var kijk = function () {
			vraag('antwoord', { id: id }).then(function (r) {
				var d = (r && r.data) || {};
				if (!r || !r.success) {
					fouten++;
					/* Een haperende verbinding is geen mislukte vraag: Bennie werkt
					   op de server door. Pas na een flinke reeks geven we het op. */
					if (fouten < 20) {
						setTimeout(kijk, 6000);
						return;
					}
					klaar();
					bericht('bennie', 'Ik kan even niet zien hoe ver ik ben. Open het paneel straks opnieuw, dan zie je mijn antwoord.', { fout: true });
					return;
				}
				fouten = 0;
				if (d.status === 'klaar' || d.status === 'mislukt') {
					klaar();
					bericht('bennie', d.antwoord || (d.status === 'klaar' ? 'Klaar.' : 'Het lukte me niet.'), { fout: d.status === 'mislukt', op: new Date().toISOString() });
					if (d.gewijzigd) {
						gewijzigd();
					}
					return;
				}
				var s = (Date.now() - staat.bezigSinds) / 1000;
				setTimeout(kijk, s < 60 ? 3000 : 6000);
			});
		};
		setTimeout(kijk, 2500);
	}

	function klaar() {
		staat.lopend = null;
		staat.bezigSinds = 0;
		clearInterval(staat.klok);
		bezig(false);
	}

	/* Heeft Bennie iets veranderd, dan is de pagina naast het paneel verouderd.
	   Niet zomaar herladen: in wp-admin kan een half ingevuld formulier staan,
	   en op de voorkant wil ze misschien eerst zijn antwoord lezen. Het paneel
	   blijft na het herladen open met het gesprek erin. */
	function gewijzigd() {
		staat.gewijzigd = true;
		el.melding.textContent = W.kant === 'beheer'
			? 'Ik heb iets op je site aangepast. Vernieuw deze pagina voordat je zelf iets opslaat.'
			: 'Ik heb iets op je site aangepast. Vernieuw de pagina om het te zien.';
		var knop = maak('button', 'wss-bennie-actie', 'Nu vernieuwen');
		knop.type = 'button';
		knop.addEventListener('click', function () { window.location.reload(); });
		el.melding.appendChild(knop);
		el.melding.hidden = false;
	}

	/* ---------------- een afbeelding maken ---------------- */

	function maakBeeld() {
		var opdracht = el.beeldTekst.value.trim();
		if (!opdracht || staat.beeldBezig) {
			el.beeldTekst.focus();
			return;
		}
		staat.beeldBezig = true;
		el.beeldMaak.disabled = true;
		el.beeldMaak.textContent = 'Bezig, dit duurt een minuut of twee…';
		bericht('zij', 'Afbeelding genereren: ' + opdracht, { op: new Date().toISOString() });
		var wacht = maak('div', 'wss-bennie-bezig');
		var stip = maak('span', 'wss-bennie-stipjes');
		stip.appendChild(maak('i'));
		stip.appendChild(maak('i'));
		stip.appendChild(maak('i'));
		wacht.appendChild(stip);
		wacht.appendChild(maak('span', '', 'Ik maak je afbeelding'));
		el.berichten.appendChild(wacht);
		naarOnder();

		vraag('beeld', { post: W.pagina.post_id, bron: staat.bron || 0, opdracht: opdracht }).then(function (r) {
			wacht.remove();
			staat.beeldBezig = false;
			el.beeldMaak.disabled = false;
			el.beeldMaak.textContent = 'Maak afbeelding';
			var d = (r && r.data) || {};
			if (!r || !r.success || !d.url) {
				bericht('bennie', d.error || 'Het maken lukte niet. Probeer het zo nog eens.', { fout: true });
				return;
			}
			var b = bericht('bennie', 'Hier is je afbeelding. Wil je hem gebruiken?', {});
			var img = maak('img', '');
			img.src = d.url;
			img.alt = 'Nieuwe afbeelding';
			img.addEventListener('load', naarOnder);
			b.appendChild(img);
			var knoppen = maak('div', 'wss-bennie-knoppen');
			var hoofd = maak('button', 'wss-bennie-actie is-hoofd', 'Als hoofdfoto');
			var galerij = maak('button', 'wss-bennie-actie', 'In de galerij');
			hoofd.type = 'button';
			galerij.type = 'button';
			var zet = function (doel) {
				hoofd.disabled = true;
				galerij.disabled = true;
				vraag('beeld_zetten', { post: W.pagina.post_id, url: d.url, mime: d.mime || 'image/png', doel: doel }).then(function (z) {
					if (z && z.success) {
						knoppen.remove();
						bericht('bennie', doel === 'galerij' ? 'Hij staat in de galerij van je product.' : 'Hij staat er nu op als hoofdfoto. De oude hoofdfoto staat in de galerij.', {});
						gewijzigd();
					} else {
						hoofd.disabled = false;
						galerij.disabled = false;
						bericht('bennie', (z && z.data && z.data.error) || 'Dat lukte niet.', { fout: true });
					}
				});
			};
			hoofd.addEventListener('click', function () { zet('hoofd'); });
			galerij.addEventListener('click', function () { zet('galerij'); });
			knoppen.appendChild(hoofd);
			knoppen.appendChild(galerij);
			b.appendChild(knoppen);
			naarOnder();
		});
	}

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', bouwKnop);
	} else {
		bouwKnop();
	}
}());
