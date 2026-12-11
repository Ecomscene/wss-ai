/*
 * Werken met Bennie: het venster.
 *
 * Links de pagina waar je stond (in een iframe, zodat je het resultaat ziet),
 * rechts de chat. Een vraag gaat via admin-ajax naar Webshopschool; daar doet
 * Bennie het werk en dit script vraagt om de paar seconden hoe het ervoor
 * staat. Sluit je het venster, dan werkt Bennie gewoon door: bij het opnieuw
 * openen pakt het script de lopende vraag weer op.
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
		beeldBezig: false
	};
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
			knop.addEventListener('click', openen);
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
				openen();
			});
		}
		zetTellers();
	}

	/* ---------------- het venster ---------------- */

	function voorbeeldAdres(soort) {
		var p = W.pagina || {};
		var basis = soort === 'site' && p.link ? p.link : (p.url || window.location.href);
		try {
			var u = new URL(basis, window.location.href);
			u.searchParams.set(W.frame, '1');
			return u.toString();
		} catch (e) {
			return basis;
		}
	}

	function zetVoorbeeld(soort) {
		el.frame.src = voorbeeldAdres(soort);
		staat.voorbeeld = soort;
		var p = W.pagina || {};
		var adres = soort === 'site' && p.link ? p.link : (p.url || window.location.href);
		el.adres.textContent = adres;
		el.nieuwTab.href = adres;
		[].forEach.call(el.tabs.querySelectorAll('.wss-bennie-tab'), function (t) {
			t.classList.toggle('is-aan', t.getAttribute('data-soort') === soort);
		});
	}

	/* Staat ze in wp-admin op een bewerkscherm, dan laten we de pagina zien
	   zoals een bezoeker hem ziet: een tweede bewerkscherm in het venster is
	   verwarrend, en daar zie je een wijziging van Bennie niet aan. */
	function standaardVoorbeeld() {
		return W.kant === 'beheer' && W.pagina && W.pagina.link ? 'site' : 'pagina';
	}

	/* Klikt ze in het venster door, dan valt de vlag uit het adres en komen
	   adminbalk, menu en een tweede Bennie terug. Zelfde domein, dus we halen
	   ze er na elke navigatie zelf weer uit. */
	function kaalVenster() {
		try {
			var d = el.frame.contentDocument;
			if (d && d.location && d.location.href !== 'about:blank') {
				var u = new URL(d.location.href);
				u.searchParams.delete(W.frame);
				el.adres.textContent = u.toString();
				el.nieuwTab.href = u.toString();
			}
			if (!d || !d.head || d.getElementById('wss-bennie-venster-stijl')) {
				return;
			}
			var st = d.createElement('style');
			st.id = 'wss-bennie-venster-stijl';
			st.textContent = W.vensterCss || '';
			d.head.appendChild(st);
		} catch (e) {
			/* Ander domein: daar kunnen we niet bij. */
		}
	}

	function herlaadVoorbeeld() {
		if (!el.frame) {
			return;
		}
		try {
			el.frame.contentWindow.location.reload();
		} catch (e) {
			el.frame.src = el.frame.src;
		}
	}

	function bouwVenster() {
		var p = W.pagina || {};
		el.laag = maak('div', 'wss-bennie-laag');
		el.laag.hidden = true;
		el.laag.addEventListener('click', sluiten);

		var v = maak('div', 'wss-bennie-venster wss-bennie');
		v.hidden = true;
		v.setAttribute('role', 'dialog');
		v.setAttribute('aria-label', 'Werken met Bennie');
		if (window.localStorage && localStorage.getItem('wssBennieCompact') === '1') {
			v.classList.add('is-compact');
		}

		/* Links: de pagina. */
		var voorbeeld = maak('div', 'wss-bennie-voorbeeld');
		var kop = maak('div', 'wss-bennie-voorbeeld-kop');
		el.tabs = maak('span', '');
		var tabPagina = maak('button', 'wss-bennie-tab', 'Deze pagina');
		tabPagina.type = 'button';
		tabPagina.setAttribute('data-soort', 'pagina');
		tabPagina.addEventListener('click', function () { zetVoorbeeld('pagina'); });
		el.tabs.appendChild(tabPagina);
		if (W.kant === 'beheer' && p.link) {
			var tabSite = maak('button', 'wss-bennie-tab', 'Op de site');
			tabSite.type = 'button';
			tabSite.setAttribute('data-soort', 'site');
			tabSite.addEventListener('click', function () { zetVoorbeeld('site'); });
			el.tabs.appendChild(document.createTextNode(' '));
			el.tabs.appendChild(tabSite);
		}
		kop.appendChild(el.tabs);
		el.adres = maak('span', 'wss-bennie-adres');
		kop.appendChild(el.adres);
		var vernieuw = maak('button', 'wss-bennie-tab', 'Vernieuwen');
		vernieuw.type = 'button';
		vernieuw.addEventListener('click', herlaadVoorbeeld);
		kop.appendChild(vernieuw);
		el.nieuwTab = maak('a', 'wss-bennie-link', 'Nieuw tabblad');
		el.nieuwTab.target = '_blank';
		el.nieuwTab.rel = 'noopener';
		kop.appendChild(el.nieuwTab);
		voorbeeld.appendChild(kop);
		el.frame = maak('iframe', '');
		el.frame.title = 'Voorbeeld van de pagina';
		el.frame.addEventListener('load', kaalVenster);
		voorbeeld.appendChild(el.frame);
		v.appendChild(voorbeeld);

		/* Rechts: de chat. */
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
		var compact = maak('button', 'wss-bennie-ikoon', '⇔');
		compact.type = 'button';
		compact.title = 'Pagina tonen of verbergen';
		compact.addEventListener('click', function () {
			var aan = !v.classList.contains('is-compact');
			v.classList.toggle('is-compact', aan);
			if (window.localStorage) {
				localStorage.setItem('wssBennieCompact', aan ? '1' : '0');
			}
			if (!aan && !el.frame.src) {
				zetVoorbeeld(standaardVoorbeeld());
			}
		});
		chatkop.appendChild(compact);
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
		if (p.product) {
			el.gereedschap = maak('div', 'wss-bennie-gereedschap');
			var beeldKnop = maak('button', 'wss-bennie-actie', 'Afbeelding genereren');
			beeldKnop.type = 'button';
			beeldKnop.addEventListener('click', function () {
				el.beeldvak.hidden = !el.beeldvak.hidden;
				if (!el.beeldvak.hidden) {
					el.beeldTekst.focus();
				}
			});
			el.gereedschap.appendChild(beeldKnop);
			invoer.appendChild(el.gereedschap);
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
		document.body.appendChild(el.laag);
		document.body.appendChild(v);
		el.venster = v;

		document.addEventListener('keydown', function (e) {
			if (e.key === 'Escape' && staat.open) {
				sluiten();
			}
		});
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
		el.laag.hidden = false;
		el.venster.hidden = false;
		if (!el.frame.src && !el.venster.classList.contains('is-compact')) {
			zetVoorbeeld(standaardVoorbeeld());
		}
		if (!staat.geladen) {
			laadStand();
		}
		setTimeout(function () { el.tekst.focus(); }, 50);
	}

	function sluiten() {
		staat.open = false;
		el.laag.hidden = true;
		el.venster.hidden = true;
		/* Heeft Bennie iets veranderd, dan is wat er achter het venster staat
		   verouderd. Op de voorkant laden we opnieuw; in wp-admin niet zomaar,
		   want daar kan een half ingevuld formulier staan. Dan een melding. */
		if (staat.gewijzigd) {
			if (W.kant === 'voorkant') {
				window.location.reload();
				return;
			}
			toonPaginaMelding();
		}
	}

	function toonPaginaMelding() {
		if (document.getElementById('wss-bennie-paginamelding')) {
			return;
		}
		var m = maak('div', 'wss-bennie notice notice-warning');
		m.id = 'wss-bennie-paginamelding';
		m.style.cssText = 'position:fixed;left:50%;top:44px;transform:translateX(-50%);z-index:99994;padding:10px 14px;background:#fff;border-left:4px solid #dba617;box-shadow:0 4px 18px rgba(0,0,0,.15)';
		m.appendChild(document.createTextNode('Bennie heeft iets aangepast. Vernieuw deze pagina voordat je zelf iets opslaat, anders zet je zijn wijziging terug. '));
		var knop = maak('button', 'button button-primary', 'Nu vernieuwen');
		knop.type = 'button';
		knop.addEventListener('click', function () { window.location.reload(); });
		m.appendChild(knop);
		document.body.appendChild(m);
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
		el.bezigTekst.textContent = 'Bennie is bezig (' + t + ')' + (s > 45 ? '. Je mag dit venster sluiten, ik werk door.' : '');
	}

	function versturen() {
		var tekst = el.tekst.value.trim();
		if (!tekst || staat.lopend) {
			return;
		}
		el.tekst.value = '';
		el.tekst.style.height = 'auto';
		bericht('zij', tekst, { op: new Date().toISOString() });
		staat.bezigSinds = Date.now();
		bezig(true);
		vraag('vraag', { tekst: tekst, pagina: JSON.stringify(W.pagina || {}) }).then(function (r) {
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
					bericht('bennie', 'Ik kan even niet zien hoe ver ik ben. Open dit venster straks opnieuw, dan zie je mijn antwoord.', { fout: true });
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

	function gewijzigd() {
		staat.gewijzigd = true;
		herlaadVoorbeeld();
		if (W.kant === 'beheer') {
			el.melding.textContent = 'Ik heb iets op je site aangepast. Vernieuw deze pagina voordat je zelf iets opslaat.';
			var knop = maak('button', 'wss-bennie-actie', 'Nu vernieuwen');
			knop.type = 'button';
			knop.addEventListener('click', function () { window.location.reload(); });
			el.melding.appendChild(knop);
			el.melding.hidden = false;
		}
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
