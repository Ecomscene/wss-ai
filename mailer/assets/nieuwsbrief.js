/**
 * De nieuwsbrief-samensteller.
 *
 * Apart van admin.js omdat dit bestand wél jQuery nodig heeft: de mediakiezer
 * van WordPress en de productzoeker van WooCommerce draaien er allebei op. De
 * rest van de beheerschermen blijft daardoor zonder afhankelijkheden.
 *
 * DE NUMMERING VAN DE BLOKKEN
 * Elk blok heeft velden met een naam als blokken[3][tekst]. Bij het toevoegen
 * of verwijderen wordt er niet geprobeerd slim te zijn: alle blokken worden
 * daarna opnieuw doorgenummerd. Gaten in de nummering zou PHP netjes opvangen,
 * maar dan staat er iets in de HTML wat niet klopt met wat je ziet, en dat is
 * precies het soort verschil waar je een uur naar zoekt.
 */
( function ( $ ) {
	'use strict';

	var $blokken = $( '#wsfm-blokken' );
	if ( ! $blokken.length ) {
		return;
	}

	var T = window.wsfmBrief || {};

	/* ---------------- nummering ---------------- */

	function hernummer() {
		$blokken.children( '.wsfm-blok' ).each( function ( index ) {
			$( this )
				.find( '[name]' )
				.each( function () {
					this.name = this.name.replace( /blokken\[[^\]]*\]/, 'blokken[' + index + ']' );
				} );
		} );
	}

	/* ---------------- blokken toevoegen en ordenen ---------------- */

	$( '.wsfm-voeg-toe' ).on( 'click', function () {
		var soort = $( this ).data( 'soort' );
		var bron = $( '#wsfm-bouwstenen [data-bouwsteen="' + soort + '"] .wsfm-blok' );

		if ( ! bron.length ) {
			return;
		}

		var nieuw = bron.clone();
		$blokken.append( nieuw );
		hernummer();

		/**
		 * De productzoeker klaarzetten.
		 *
		 * De bouwsteen draagt de klasse wc-product-search nog niet, juist zodat
		 * WooCommerce hem in het verborgen vak met rust laat. Hier krijgt hij hem,
		 * en dan zegt de trigger dat er iets nieuws klaarstaat.
		 *
		 * Het opruimen erbij is een vangnet: mocht er ooit tóch een opgetuigde
		 * lijst meekomen, dan wordt die eerst weer kaal gemaakt. Zonder dat is het
		 * gevolg een zoekbalk waarin je kunt typen zonder dat er iets gebeurt, en
		 * dat is een storing waar je lang naar kunt kijken.
		 */
		nieuw.find( '.select2, .select2-container' ).remove();
		nieuw.find( '[data-wsfm-zoeker]' )
			.removeClass( 'enhanced select2-hidden-accessible' )
			.removeAttr( 'data-select2-id tabindex aria-hidden' )
			.addClass( 'wc-product-search' );
		$( document.body ).trigger( 'wc-enhanced-select-init' );

		nieuw.find( 'input[type="text"], textarea' ).first().trigger( 'focus' );
	} );

	$blokken.on( 'click', '.wsfm-weg', function () {
		if ( ! window.confirm( T.wegVragen || 'Dit blok weghalen?' ) ) {
			return;
		}
		$( this ).closest( '.wsfm-blok' ).remove();
		hernummer();
	} );

	$blokken.on( 'click', '.wsfm-omhoog', function () {
		var $blok = $( this ).closest( '.wsfm-blok' );
		$blok.prev( '.wsfm-blok' ).before( $blok );
		hernummer();
	} );

	$blokken.on( 'click', '.wsfm-omlaag', function () {
		var $blok = $( this ).closest( '.wsfm-blok' );
		$blok.next( '.wsfm-blok' ).after( $blok );
		hernummer();
	} );

	/* ---------------- zelf samenstellen of eigen HTML ---------------- */

	var $html = $( '#wsfm-html' );
	var $controle = $( '#wsfm-html-controle' );

	function soort() {
		return $( 'input[name="nieuwsbrief_soort"]:checked' ).val() || 'blokken';
	}

	/**
	 * Laten zien wat bij de gekozen manier hoort.
	 *
	 * De verborgen helft blijft in het formulier staan en wordt dus ook
	 * opgeslagen. Dat is met opzet: wie heen en weer schakelt om te vergelijken
	 * moet niet ontdekken dat zijn blokken weg zijn.
	 */
	function toonSoort() {
		var eigen = 'eigen' === soort();

		$( '.wsfm-alleen-blokken' ).toggle( ! eigen );
		$( '.wsfm-alleen-eigen' ).toggle( eigen );
		$( '.wsfm-soort' ).each( function () {
			$( this ).toggleClass( 'is-gekozen', !! $( this ).find( 'input' ).prop( 'checked' ) );
		} );
	}

	$( 'input[name="nieuwsbrief_soort"]' ).on( 'change', toonSoort );
	toonSoort();

	/* Het bestand wordt hier in de browser gelezen en in het tekstvak gezet.
	   Een echte upload zou een multipart-formulier, een tijdelijke map en een
	   opruimactie kosten, en dat alles om tekst te verplaatsen die we ook
	   gewoon kunnen inlezen. */
	$( '#wsfm-html-bestand' ).on( 'change', function () {
		var bestand = this.files && this.files[ 0 ];
		if ( ! bestand ) {
			return;
		}

		var lezer = new window.FileReader();
		lezer.onload = function () {
			$html.val( String( lezer.result ) ).trigger( 'change' );
		};
		lezer.onerror = function () {
			window.alert( T.bestandFout || 'Dat bestand kon niet gelezen worden.' );
		};
		lezer.readAsText( bestand );
	} );

	/**
	 * Wat er straks misgaat, onder het tekstvak.
	 *
	 * @param {Array} lijst Waarschuwingen van de server.
	 */
	function toonControle( lijst ) {
		if ( ! $controle.length ) {
			return;
		}

		$controle.empty();

		if ( ! lijst || ! lijst.length ) {
			return;
		}

		$.each( lijst, function ( i, punt ) {
			$( '<p></p>' )
				.addClass( 'wsfm-html-punt is-' + ( 'fout' === punt.soort ? 'fout' : 'letop' ) )
				.text( punt.tekst )
				.appendTo( $controle );
		} );
	}

	/* ---------------- gewone velden in een eigen ontwerp ---------------- */

	/**
	 * Tekst en foto's aanpassen zonder de code te lezen.
	 *
	 * Wat in het ontwerp tussen <!--veld:soort|Label--> en <!--/veld--> staat
	 * krijgt hier een tekstvak of een fotokiezer. Zie zonder_velden() in
	 * class-eigen-html.php voor de schrijfwijze.
	 *
	 * Het codevak blijft de enige plek waar de inhoud staat: elk veld schrijft
	 * daar meteen in terug. Daardoor hoeven opslaan, voorbeeld en proefmail
	 * niets van velden te weten. De velden hebben met opzet geen name.
	 */
	var $velden = $( '#wsfm-velden' );
	var VELD = /<!--veld:(tekst|alineas|beeld)\|([^|>]*?)(?:\|(\d+))?(?:\|(\d+))?-->([\s\S]*?)<!--\/veld-->/g;

	function leesVelden() {
		var uit = [];
		var m;

		VELD.lastIndex = 0;
		while ( ( m = VELD.exec( $html.val() || '' ) ) ) {
			var begin = m.index + m[ 0 ].indexOf( '-->' ) + 3;
			uit.push( {
				soort: m[ 1 ],
				label: ontcijfer( m[ 2 ] ),
				breed: parseInt( m[ 3 ], 10 ) || 600,
				hoek: parseInt( m[ 4 ], 10 ) || 0,
				inhoud: m[ 5 ],
				begin: begin,
				eind: begin + m[ 5 ].length,
			} );
		}

		return uit;
	}

	/* Een los document: daarin laadt niets en draait niets. */
	function ontcijfer( html ) {
		return new window.DOMParser().parseFromString( html, 'text/html' ).body.textContent;
	}

	function codeer( tekst ) {
		return String( tekst )
			.replace( /&/g, '&amp;' )
			.replace( /</g, '&lt;' )
			.replace( />/g, '&gt;' )
			.replace( /"/g, '&quot;' )
			.replace( /\u00a0/g, '&nbsp;' );
	}

	/* Enter is een nieuwe regel, **zo** is vet. */
	function naarTekst( html ) {
		return ontcijfer(
			html
				.replace( /[\r\n]+\s*/g, ' ' )
				.replace( /<br\s*\/?>\s?/gi, '\uE000' )
				.replace( /<\/?(?:strong|b)>/gi, '**' )
		).replace( /\uE000/g, '\n' );
	}

	function naarHtml( tekst ) {
		return codeer( tekst.replace( /\r\n?/g, '\n' ) )
			.replace( /\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>' )
			.replace( /\n/g, '<br>' );
	}

	var ALINEA = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;

	/**
	 * Kan dit veld veilig als tekst bewerkt worden?
	 *
	 * Staat er andere opmaak in, zoals een link, dan zou die bij de eerste
	 * letter verdwijnen. Zo'n stuk laten we dus alleen in de code staan.
	 */
	function bewerkbaar( veld ) {
		if ( 'beeld' === veld.soort ) {
			return true;
		}

		var rest = veld.inhoud;
		if ( 'alineas' === veld.soort ) {
			if ( ! /^\s*<p\b/i.test( rest ) || '' !== rest.replace( ALINEA, '' ).trim() ) {
				return false;
			}
			rest = rest.replace( ALINEA, '$1' );
		}

		return ! /<(?!br\s*\/?>|\/?(?:strong|b)>)/i.test( rest );
	}

	function toonWaarde( veld ) {
		if ( 'alineas' !== veld.soort ) {
			return naarTekst( veld.inhoud );
		}

		var stukken = [];
		veld.inhoud.replace( ALINEA, function ( heel, binnen ) {
			stukken.push( naarTekst( binnen ) );
			return heel;
		} );
		return stukken.join( '\n\n' );
	}

	/**
	 * De nieuwe inhoud van een veld in het codevak zetten.
	 *
	 * Op positie en niet met zoek-en-vervang: twee velden met dezelfde tekst
	 * mogen elkaar niet raken.
	 */
	function schrijfVeld( nummer, maak ) {
		var veld = leesVelden()[ nummer ];
		if ( ! veld ) {
			return;
		}
		var html = $html.val();
		$html.val( html.slice( 0, veld.begin ) + maak( veld ) + html.slice( veld.eind ) );
	}

	function maakTekst( veld, tekst ) {
		if ( 'alineas' !== veld.soort ) {
			return naarHtml( tekst );
		}

		/* Elke alinea krijgt de opmaak van de eerste. Is alles gewist, dan blijft
		   er een lege over, anders is die opmaak kwijt zodra er weer getypt wordt. */
		var open = veld.inhoud.match( /<p\b[^>]*>/i )[ 0 ];
		var delen = tekst.split( /\r?\n[ \t]*\r?\n\s*/ ).filter( function ( deel ) {
			return '' !== deel.trim();
		} );

		return ( delen.length ? delen : [ '' ] )
			.map( function ( deel ) {
				return open + naarHtml( deel.trim() ) + '</p>';
			} )
			.join( '' );
	}

	function maakBeeld( veld, url, alt ) {
		return (
			'<img src="' + codeer( url ) + '" width="' + veld.breed + '" alt="' + codeer( alt ) + '"' +
			' style="display:block;width:100%;max-width:' + veld.breed + 'px;height:auto;border:0;' +
			( veld.hoek ? 'border-radius:' + veld.hoek + 'px;' : '' ) + '">'
		);
	}

	function beeldAdres( veld ) {
		var beeld = new window.DOMParser().parseFromString( veld.inhoud, 'text/html' ).querySelector( 'img' );
		return beeld ? beeld.getAttribute( 'src' ) || '' : '';
	}

	function tekenVelden() {
		if ( ! $velden.length ) {
			return;
		}

		var aantal = 0;
		$velden.empty();

		$.each( leesVelden(), function ( nummer, veld ) {
			if ( ! bewerkbaar( veld ) ) {
				return;
			}
			aantal++;

			var id = 'wsfm-veld-' + nummer;
			var $rij = $( '<div class="wsfm-veld"></div>' ).appendTo( $velden );

			if ( 'beeld' === veld.soort ) {
				var adres = beeldAdres( veld );
				$( '<strong></strong>' ).text( veld.label ).appendTo( $rij );
				$( '<img alt="">' ).attr( 'src', adres ).toggle( !! adres ).appendTo( $rij );
				$( '<button type="button" class="button wsfm-veld-beeld"></button>' )
					.attr( 'data-nummer', nummer )
					.attr( 'aria-label', ( T.kiesBeeld || 'Kies een afbeelding' ) + ': ' + veld.label )
					.text( T.kiesBeeld || 'Kies een afbeelding' )
					.appendTo( $rij );
				return;
			}

			var waarde = toonWaarde( veld );
			$( '<label></label>' ).attr( 'for', id ).text( veld.label ).appendTo( $rij );
			$( '<textarea class="large-text wsfm-veld-tekst"></textarea>' )
				.attr( { id: id, 'data-nummer': nummer } )
				.prop( 'rows', 'alineas' === veld.soort ? 12 : Math.min( 6, Math.max( 1, Math.ceil( waarde.length / 65 ), waarde.split( '\n' ).length ) ) )
				.val( waarde )
				.appendTo( $rij );
		} );

		if ( aantal ) {
			$( '<p class="description"></p>' )
				.text( T.veldenUitleg || 'Pas hier je teksten en foto\'s aan. Een enter is een nieuwe regel en **tekst tussen sterretjes** wordt vet. Klik daarna op opslaan.' )
				.prependTo( $velden );
		}

		$velden.prop( 'hidden', ! aantal );
		$( '#wsfm-html-code' ).prop( 'open', ! aantal ).children( 'summary' ).prop( 'hidden', ! aantal );
	}

	$velden.on( 'input', '.wsfm-veld-tekst', function () {
		var tekst = this.value;
		schrijfVeld( parseInt( this.getAttribute( 'data-nummer' ), 10 ), function ( veld ) {
			return maakTekst( veld, tekst );
		} );
	} );

	$velden.on( 'click', '.wsfm-veld-beeld', function () {
		var $knop = $( this );
		var kiezer = wp.media( {
			title: T.kiesBeeld || 'Kies een afbeelding',
			library: { type: 'image' },
			button: { text: T.gebruikBeeld || 'Gebruiken' },
			multiple: false,
		} );

		kiezer.on( 'select', function () {
			var beeld = kiezer.state().get( 'selection' ).first().toJSON();
			/* Groot genoeg voor een scherp scherm, maar niet het origineel van
			   tien megabyte dat zo uit de camera komt. */
			var url = beeld.sizes && beeld.sizes.large ? beeld.sizes.large.url : beeld.url;

			schrijfVeld( parseInt( $knop.attr( 'data-nummer' ), 10 ), function ( veld ) {
				return maakBeeld( veld, url, beeld.alt || veld.label );
			} );
			$knop.siblings( 'img' ).attr( 'src', url ).show();
			straks();
		} );

		kiezer.open();
	} );

	/* Wie de code zelf aanpast of een ander bestand kiest, krijgt de velden die
	   daarbij horen. Het codevak klapt dan niet dicht onder zijn handen. */
	$html.on( 'change', function () {
		var open = $( '#wsfm-html-code' ).prop( 'open' );
		tekenVelden();
		if ( open ) {
			$( '#wsfm-html-code' ).prop( 'open', true );
		}
	} );
	tekenVelden();

	/* ---------------- de gekozen sjabloonkaart ---------------- */

	function markeerSjabloon() {
		$( '.wsfm-sjabloon' ).each( function () {
			$( this ).toggleClass( 'is-gekozen', $( this ).find( 'input' ).is( ':checked' ) );
		} );
	}

	$( 'input[name="nieuwsbrief_sjabloon"]' ).on( 'change', markeerSjabloon );
	markeerSjabloon();

	/* ---------------- afbeelding kiezen ---------------- */

	$blokken.on( 'click', '.wsfm-kies-beeld', function () {
		var $vak = $( this ).closest( '.wsfm-beeld-vak' );

		var kiezer = wp.media( {
			title: T.kiesBeeld || 'Kies een afbeelding',
			library: { type: 'image' },
			button: { text: T.gebruikBeeld || 'Gebruiken' },
			multiple: false,
		} );

		kiezer.on( 'select', function () {
			var beeld = kiezer.state().get( 'selection' ).first().toJSON();
			var klein =
				beeld.sizes && beeld.sizes.medium ? beeld.sizes.medium.url : beeld.url;

			$vak.find( '.wsfm-beeld-id' ).val( beeld.id );
			$vak.find( '.wsfm-beeld-voor' ).show().find( 'img' ).attr( 'src', klein );
		} );

		kiezer.open();
	} );

	/* ---------------- ontvangers tellen ---------------- */

	var $doelgroep = $( '#wsfm-doelgroep' );
	var $aantal = $( '#wsfm-aantal' );

	function tel() {
		if ( ! $doelgroep.length ) {
			return;
		}

		$aantal.text( T.tellen || 'Bezig met tellen...' );

		$.post( window.wsfmAdmin.ajaxUrl, {
			action: 'wsfm_count_audience',
			_ajax_nonce: window.wsfmAdmin.adminNonce,
			doelgroep: $doelgroep.val(),
		} )
			.done( function ( res ) {
				if ( res && res.success ) {
					$aantal.text( res.data.tekst );
				} else {
					$aantal.text( T.telFout || 'Het aantal kon niet opgehaald worden.' );
				}
			} )
			.fail( function () {
				$aantal.text( T.telFout || 'Het aantal kon niet opgehaald worden.' );
			} );
	}

	$doelgroep.on( 'change', tel );

	/**
	 * Waarschuwen als er een klantgroep gekozen wordt.
	 *
	 * Niet tegenhouden: naar je eigen klanten mailen mag. Maar het is een andere
	 * beslissing dan naar een lijst mailen, en die hoort zichtbaar te zijn op het
	 * moment dat je hem neemt, niet in een handleiding.
	 */
	function letOp() {
		var gekozen = $doelgroep.find( 'option:selected' );
		$( '.wsfm-klantgroep-let-op' ).prop( 'hidden', '1' !== String( gekozen.data( 'klantgroep' ) ) );
	}

	$doelgroep.on( 'change', letOp );
	letOp();
	tel();

	/* ---------------- bekijken en proefmail ---------------- */

	/**
	 * De hele samensteller als formuliergegevens.
	 *
	 * Uit het formulier en niet uit wat er is opgeslagen: je wilt zien wat je nu
	 * getypt hebt, niet wat er stond toen je voor het laatst opsloeg.
	 */
	function inhoud() {
		hernummer();

		var gegevens = $( '#wsfm-brief-form' )
			.serializeArray()
			.filter( function ( veld ) {
				return veld.name.indexOf( 'blokken[' ) === 0;
			} );

		gegevens.push( { name: 'onderwerp', value: $( '#wsfm-onderwerp' ).val() || '' } );
		gegevens.push( {
			name: 'sjabloon',
			value: $( 'input[name="nieuwsbrief_sjabloon"]:checked' ).val() || 'rustig',
		} );
		gegevens.push( { name: 'soort', value: soort() } );

		/* Alleen meesturen als hij ook gebruikt wordt. Wie een ontwerp geplakt
		   heeft en daarna terugschakelt naar de samensteller, stuurt anders bij
		   elke toetsaanslag honderd kilobyte mee die niets doet. */
		if ( 'eigen' === soort() ) {
			gegevens.push( { name: 'nieuwsbrief_html', value: $html.val() || '' } );
		}
		gegevens.push( { name: '_ajax_nonce', value: window.wsfmAdmin.adminNonce } );

		return gegevens;
	}

	/* ---------------- het voorbeeld dat meebeweegt ---------------- */

	var $voorbeeld = $( '.wsfm-briefvoorbeeld' );
	var $frame = $( '#wsfm-voorbeeld-frame' );
	var $stand = $( '.wsfm-briefvoorbeeld-stand' );
	var wachten = null;
	var bezig = false;
	var nogEens = false;

	/**
	 * De mail op ware grootte in het vak passen.
	 *
	 * De schaal wordt hier uitgerekend en staat niet vast in de stylesheet: de
	 * zijbalk is op een breed scherm ruimer dan op een smal, en een vaste schaal
	 * zou op de een een rand overhouden en op de ander afsnijden.
	 */
	function pasIn() {
		if ( ! $voorbeeld.length ) {
			return;
		}

		var breed = 'mobiel' === $voorbeeld.attr( 'data-breed' ) ? 390 : 600;
		var ruimte = $voorbeeld.width();
		var schaal = Math.min( 1, ruimte / breed );

		$frame.css( {
			width: breed + 'px',
			height: Math.round( $voorbeeld.height() / schaal ) + 'px',
			transform: 'scale(' + schaal + ')',
			/* Bij telefoonbreedte past hij zonder schalen; dan hem centreren in
			   plaats van links plakken. */
			marginLeft: schaal < 1 ? 0 : Math.max( 0, ( ruimte - breed ) / 2 ) + 'px',
		} );
	}

	/**
	 * Het voorbeeld opnieuw ophalen.
	 *
	 * Er loopt er nooit meer dan een tegelijk. Wie snel typt zou anders tien
	 * verzoeken tegelijk hebben lopen, en dan bepaalt de volgorde waarin ze
	 * terugkomen wat je ziet: soms een oudere versie dan wat er staat.
	 */
	function ververs() {
		if ( ! $frame.length ) {
			return;
		}
		if ( bezig ) {
			nogEens = true;
			return;
		}

		bezig = true;
		$stand.text( T.bezig || 'Momentje...' );

		$.post(
			window.wsfmAdmin.ajaxUrl,
			inhoud().concat( [ { name: 'action', value: 'wsfm_preview_newsletter' } ] )
		)
			.done( function ( res ) {
				if ( res && res.success ) {
					/* srcdoc in plaats van in het document schrijven: dan is de
					   inhoud van het frame afgeschermd van deze pagina, en dat is
					   waar het thuishoort. */
					$frame.attr( 'srcdoc', res.data.html );
					$stand.text( '' );
					toonControle( res.data.waarschuwingen );
				} else {
					$stand.text( ( res && res.data && res.data.message ) || T.fout || '' );
				}
			} )
			.fail( function () {
				$stand.text( T.fout || '' );
			} )
			.always( function () {
				bezig = false;
				if ( nogEens ) {
					nogEens = false;
					ververs();
				}
			} );
	}

	/**
	 * Verversen, maar niet bij elke toetsaanslag.
	 *
	 * Een halve seconde stil betekent: hij is even klaar met typen. Elke letter
	 * een verzoek zou de server bezighouden met tekst die een tel later toch
	 * weer anders is.
	 */
	function straks() {
		window.clearTimeout( wachten );
		wachten = window.setTimeout( ververs, 500 );
	}

	if ( $frame.length ) {
		/* Alles in de samensteller telt mee: de velden, de blokken, het sjabloon.
		   Op het formulier geluisterd en niet per veld, want er komen blokken bij
		   en die bestaan nu nog niet. */
		$( '#wsfm-brief-form' ).on( 'input change', 'input, textarea, select', straks );

		/* Een blok toevoegen, weghalen of verplaatsen verandert niets aan een
		   veld, dus die klikken hebben hun eigen aanleiding nodig. */
		$( '.wsfm-voeg-toe' ).on( 'click', straks );
		$blokken.on( 'click', '.wsfm-weg, .wsfm-omhoog, .wsfm-omlaag', straks );

		$( '.wsfm-briefvoorbeeld-balk .wsfm-breedtes .button' ).on( 'click', function () {
			$( '.wsfm-briefvoorbeeld-balk .wsfm-breedtes .button' ).removeClass( 'is-actief' );
			$( this ).addClass( 'is-actief' );
			$voorbeeld.attr( 'data-breed', $( this ).data( 'breed' ) );
			pasIn();
		} );

		$( window ).on( 'resize', pasIn );

		pasIn();
		ververs();
	}


	$( '#wsfm-bekijk' ).on( 'click', function () {
		var $knop = $( this );
		var oud = $knop.text();

		$knop.prop( 'disabled', true ).text( T.bezig || 'Momentje...' );

		/* Het venster nu openen en niet in de .done(). Een popup die pas na een
		   serverantwoord opengaat, telt bij de browser niet meer als iets wat de
		   gebruiker deed, en wordt geblokkeerd. */
		var venster = window.open( '', 'wsfm-voorbeeld', 'width=700,height=900,scrollbars=yes' );

		$.post(
			window.wsfmAdmin.ajaxUrl,
			inhoud().concat( [ { name: 'action', value: 'wsfm_preview_newsletter' } ] )
		)
			.done( function ( res ) {
				$knop.prop( 'disabled', false ).text( oud );

				if ( ! venster ) {
					window.alert( T.popup || 'Je browser blokkeerde het voorbeeldvenster.' );
					return;
				}
				if ( ! res || ! res.success ) {
					venster.close();
					window.alert( ( res && res.data && res.data.message ) || T.fout );
					return;
				}

				/* Niet de mail zelf in het venster schrijven maar in een
				   afgeschermd frame erbinnen. Een aangeleverde nieuwsbrief is
				   HTML van buiten; die hoort niet te kunnen draaien alsof het
				   een stuk van wp-admin is. srcdoc als eigenschap zetten en
				   niet als attribuut, dan hoeft er niets ontweken te worden. */
				venster.document.open();
				venster.document.write(
					'<!DOCTYPE html><html><head><meta charset="utf-8"></head>' +
						'<body style="margin:0"><iframe id="wsfm-v" sandbox="" ' +
						'style="border:0;width:100%;height:100vh;display:block"></iframe></body></html>'
				);
				venster.document.close();
				venster.document.title = res.data.subject;
				venster.document.getElementById( 'wsfm-v' ).srcdoc = res.data.html;
			} )
			.fail( function () {
				$knop.prop( 'disabled', false ).text( oud );
				if ( venster ) {
					venster.close();
				}
				window.alert( T.fout || 'Er ging iets mis.' );
			} );
	} );

	$( '#wsfm-proef' ).on( 'click', function () {
		var $knop = $( this );
		var $melding = $( '#wsfm-proef-melding' );

		$knop.prop( 'disabled', true );
		$melding.removeClass( 'wsfm-test-error wsfm-test-success' ).addClass( 'wsfm-test-pending' ).text( T.versturen || 'Bezig met versturen...' );

		$.post(
			window.wsfmAdmin.ajaxUrl,
			inhoud().concat( [
				{ name: 'action', value: 'wsfm_test_newsletter' },
				{ name: 'naar', value: $( '#wsfm-testadres' ).val() || '' },
			] )
		)
			.done( function ( res ) {
				$knop.prop( 'disabled', false );
				$melding.removeClass( 'wsfm-test-pending' );

				if ( res && res.success ) {
					$melding.addClass( 'wsfm-test-success' ).text( res.data.message );
				} else {
					$melding
						.addClass( 'wsfm-test-error' )
						.text( ( res && res.data && res.data.message ) || T.fout );
				}
			} )
			.fail( function () {
				$knop.prop( 'disabled', false );
				$melding.removeClass( 'wsfm-test-pending' ).addClass( 'wsfm-test-error' ).text( T.fout );
			} );
	} );

	/* ---------------- de laatste drempel ---------------- */

	$( '#wsfm-verstuur-form' ).on( 'submit', function ( e ) {
		var wat = $aantal.text();
		var vraag = ( T.zekerWeten || 'Versturen naar %s? Dit kan niet ongedaan gemaakt worden.' ).replace( '%s', wat );

		if ( ! window.confirm( vraag ) ) {
			e.preventDefault();
			return;
		}

		$( '#wsfm-verstuur' ).prop( 'disabled', true ).text( T.versturen || 'Bezig met versturen...' );
	} );

	$( '.wsfm-weggooi' ).on( 'submit', function ( e ) {
		if ( ! window.confirm( T.weggooiVragen || 'Deze nieuwsbrief weggooien?' ) ) {
			e.preventDefault();
		}
	} );
} )( jQuery );
