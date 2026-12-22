<?php
/**
 * De koppeling met de server van Webshopschool.
 *
 * De plugin meldt zich bij het activeren aan met zijn eigen webadres en krijgt
 * een sleutel terug. Herkent Webshopschool dat adres als een bestaande klant,
 * dan staat hij meteen aan; anders blijft hij op wachten staan.
 *
 * De klant hoeft dus niets in te vullen. Dat is met opzet: een veld met "plak
 * hier je sleutel" is precies de stap waar mensen op afhaken, en hij zou toch
 * uit een e-mail moeten komen die ze kwijt zijn.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class WSS_AI_Koppeling {

	const OPTIE_TOKEN  = 'wss_ai_token';
	const OPTIE_STATUS = 'wss_ai_status';
	const OPTIE_UITLEG = 'wss_ai_uitleg';
	const OPTIE_UIT    = 'wss_ai_modules_uit';
	const OPTIE_AAN    = 'wss_ai_modules_aan';

	/** Waar de server staat. Eén plek, zodat testen op een andere server kan. */
	public static function api() {
		$basis = defined( 'WSS_AI_API' ) ? WSS_AI_API : 'https://api-chat.webshopschool.nl';
		return rtrim( $basis, '/' ) . '/api/portal/plugin';
	}

	public static function token() {
		return (string) get_option( self::OPTIE_TOKEN, '' );
	}

	public static function status() {
		return (string) get_option( self::OPTIE_STATUS, 'onbekend' );
	}

	public static function uitleg() {
		return (string) get_option( self::OPTIE_UITLEG, '' );
	}

	public static function is_actief() {
		return 'actief' === self::status() && '' !== self::token();
	}

	/**
	 * Alle onderdelen die een schakelaar hebben.
	 *
	 * Eén lijst, zodat een typefout niet stilletjes een onderdeel uitzet. Dat
	 * risico is er sinds alles opt-in is: module_aan( 'voorraden' ) geeft geen
	 * foutmelding, hij geeft nee, en dan is voorraadbeheer weg zonder dat er
	 * iets kapot lijkt. tools/check-modules.php telt na dat elke naam die in de
	 * code wordt opgevraagd hier ook echt in staat.
	 */
	const MODULES = array( 'teksten', 'afbeeldingen', 'voorraad', 'nieuwsbrief', 'seoplan', 'verzoeken', 'upgrades', 'postcode', 'blackfriday', 'bennie' );

	/**
	 * Onderdelen die UIT staan tot Webshopschool ze aanzet.
	 *
	 * WAAROM ZE HIER ALLEMAAL STAAN
	 * Vroeger stond alles aan tenzij het was uitgezet, en dat was voor een
	 * webshop ook prima: er gebeurt niets tot iemand op een knop drukt. Maar bij
	 * het installeren stond dan meteen het hele gereedschap open, inclusief de
	 * onderdelen die geld kosten en de mailer die uit zichzelf post verstuurt.
	 * Een nieuwe klant zag een menu vol dingen waar hij niets mee kan.
	 *
	 * Nu is het andersom: na een installatie zie je Overzicht en Upgrades, en
	 * verder niets. Joey zet per shop aan wat die shop heeft. Weten we het niet,
	 * dan is het antwoord nee, en dat is de veilige kant: kunnen we
	 * Webshopschool niet bereiken, dan springt er niets aan.
	 *
	 * Upgrades staat er met opzet niet in. Dat is de plek waar een klant iets
	 * kan aanvragen, en juist bij een kale installatie is dat het enige dat hem
	 * verder helpt. Uitzetten kan wel, want die staat nog op "aan tenzij".
	 *
	 * Postcode (Auto-adres) staat er wel in: die raakt de afrekenpagina, en dat
	 * zet je aan bij een shop waar je het met de ondernemer over hebt gehad.
	 * Ook als hij aanstaat doet hij niets tot de winkel hem op zijn eigen
	 * pagina inschakelt.
	 *
	 * Black Friday staat er ook in: dat is voor maandklanten, niet voor
	 * proefperiodes (Joey, 19-11-2026).
	 *
	 * Bennie (Werken met Bennie) ook: die werkt op de live shop, en gaat eerst
	 * alleen bij Softie aan (Joey, 11-12-2026).
	 */
	const OPTIN = array( 'teksten', 'afbeeldingen', 'voorraad', 'nieuwsbrief', 'seoplan', 'verzoeken', 'postcode', 'blackfriday', 'bennie' );

	/**
	 * De paden die op het eigen ChatGPT van de winkel kunnen lopen. Zie
	 * class-wss-ai-eigen-ai.php. De stijlanalyse staat er bewust niet tussen:
	 * dat is eenmalig werk dat bij Webshopschool blijft.
	 */
	private static function kan_eigen_ai( $pad ) {
		return '/seo' === $pad
			|| '/foto/genereer' === $pad
			|| (bool) preg_match( '#^/foto/[^/]+/bijwerken$#', (string) $pad );
	}

	/** Loopt het werk via het eigen ChatGPT van de winkel? */
	private static function eigen_ai() {
		return class_exists( 'WSS_AI_Eigen_AI' ) && WSS_AI_Eigen_AI::is_eigen();
	}

	/**
	 * Het formaat van een foto, als verhouding die de beeldmaker kent.
	 *
	 * Alleen nodig bij het eigen ChatGPT: dat tekent opnieuw en moet weten of
	 * het staand of liggend wordt, anders verspringt de galerij. Lukt het lezen
	 * niet, dan vierkant.
	 *
	 * @param array $bron { data, mime } zoals de fotostudio hem opstuurt.
	 * @return string
	 */
	private static function formaat_van( $bron ) {
		if ( ! is_array( $bron ) || empty( $bron['data'] ) || ! function_exists( 'getimagesizefromstring' ) ) {
			return '1:1';
		}
		$maat = @getimagesizefromstring( base64_decode( (string) $bron['data'] ) ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		if ( ! $maat || empty( $maat[0] ) || empty( $maat[1] ) ) {
			return '1:1';
		}
		$r      = $maat[0] / $maat[1];
		$opties = array( '1:1' => 1, '4:5' => 0.8, '3:4' => 0.75, '2:3' => 2 / 3, '4:3' => 4 / 3, '3:2' => 1.5 );
		$beste  = '1:1';
		$afstand = INF;
		foreach ( $opties as $naam => $w ) {
			$d = abs( log( $w / $r ) );
			if ( $d < $afstand ) {
				$afstand = $d;
				$beste   = $naam;
			}
		}
		return $beste;
	}

	/**
	 * Staat dit onderdeel aan voor deze webshop?
	 *
	 * Twee soorten schakelaars, en het verschil zit in wat er gebeurt als we
	 * niets weten. Een opt-in onderdeel staat uit tenzij het met zoveel woorden
	 * aanstaat; de rest staat aan tenzij het is uitgezet.
	 */
	public static function module_aan( $naam ) {
		if ( in_array( $naam, self::OPTIN, true ) ) {
			$aan = get_option( self::OPTIE_AAN, array() );
			if ( ! is_array( $aan ) || ! in_array( $naam, $aan, true ) ) {
				return false;
			}
		} else {
			$uit = get_option( self::OPTIE_UIT, array() );
			if ( is_array( $uit ) && in_array( $naam, $uit, true ) ) {
				return false;
			}
		}

		/* Teksten en afbeeldingen kosten per keer geld. Aanstaan is dus niet
		   genoeg; er moet ook tegoed zijn. Zolang Webshopschool niets over
		   tegoed heeft gezegd geeft mag_ai() ja terug. Zie
		   class-wss-ai-budget.php.
		   Loopt het via het eigen ChatGPT van de winkel, dan kost het ons niets
		   en speelt het tegoed geen rol. */
		if ( in_array( $naam, WSS_AI_Budget::BETAALD, true ) && ! self::eigen_ai() && ! WSS_AI_Budget::mag_ai() ) {
			return false;
		}

		return true;
	}

	/**
	 * Hetzelfde antwoord als module_aan().
	 *
	 * Deze naam bestond toen alleen de mailer en AI SEO opt-in waren. Nu is
	 * bijna alles dat, en het onderscheid zit in de OPTIN-lijst hierboven in
	 * plaats van in welke methode je toevallig aanroept. Hij blijft staan omdat
	 * twee methodes die uit elkaar kunnen lopen erger zijn dan één met een oude
	 * naam: een aanroep van de verkeerde zou een onderdeel openzetten dat uit
	 * hoort te staan.
	 *
	 * @param string $naam Modulenaam.
	 * @return bool
	 */
	public static function module_aan_optin( $naam ) {
		return self::module_aan( $naam );
	}

	/**
	 * Vers ophalen zodra iemand op een WSS-scherm kijkt.
	 *
	 * WAAROM DIT ERBIJ MOEST
	 * De schakelaars kwamen alleen mee bij de dagelijkse aanmelding. Zette Joey
	 * in het paneel iets aan, dan moest hij daarna op de webshop nog op "Opnieuw
	 * koppelen" drukken, en zonder die stap leek het alsof er niets gebeurde.
	 * Twee keer achter elkaar is dat misgegaan; dan is het geen bedieningsfout
	 * meer maar een ontwerpfout.
	 *
	 * Hooguit één keer per tien minuten, en alleen op onze eigen schermen. Een
	 * beheerder die daar staat te kijken wacht toch al op ons; een bezoeker van
	 * de winkel merkt hier niets van.
	 */
	public static function vers_ophalen( $hook ) {
		if ( ! function_exists( 'wss_ai_eigen_scherm' ) || ! wss_ai_eigen_scherm( $hook ) ) {
			return;
		}
		if ( get_transient( 'wss_ai_vers' ) ) {
			return;
		}
		set_transient( 'wss_ai_vers', 1, 10 * MINUTE_IN_SECONDS );
		self::meld_aan();
	}

	/** Hoe lang de code voor het koppelen geldig is. */
	const BEWIJS_DUUR = 300;

	/**
	 * De eenmalige code waarmee deze webshop bewijst dat hij zichzelf is.
	 *
	 * WAAROM
	 * Een webadres is openbaar. Zou de server op alleen een webadres een sleutel
	 * teruggeven, dan kan iedereen zich als deze winkel voordoen. Dus sturen we
	 * een code mee die alleen hier in de database staat, en de server vraagt hem
	 * daarna op bij dit webadres. Zie beantwoord_bewijs().
	 *
	 * Staat er nog een geldige, dan gebruiken we die. Twee aanmeldingen tegelijk
	 * zouden elkaars code anders overschrijven.
	 */
	private static function bewijs() {
		$code = (string) get_transient( 'wss_ai_koppelbewijs' );
		if ( 64 !== strlen( $code ) ) {
			$code = bin2hex( random_bytes( 32 ) );
		}
		set_transient( 'wss_ai_koppelbewijs', $code, self::BEWIJS_DUUR );
		return $code;
	}

	/**
	 * De server vraagt of de code van deze webshop komt.
	 *
	 * We geven alleen de sha256 terug en nooit de code zelf: wie dit adres
	 * opvraagt, leert er niets van. Loopt er geen aanmelding, dan is het
	 * antwoord leeg.
	 */
	public static function beantwoord_bewijs() {
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended
		if ( ! isset( $_GET['wss_koppelbewijs'] ) || 'wss-ai' !== $_GET['wss_koppelbewijs'] ) {
			return;
		}
		if ( ! defined( 'DONOTCACHEPAGE' ) ) {
			define( 'DONOTCACHEPAGE', true );
		}
		nocache_headers();
		header( 'Content-Type: text/plain; charset=utf-8' );
		$code = (string) get_transient( 'wss_ai_koppelbewijs' );
		echo '' === $code ? '' : esc_html( hash( 'sha256', $code ) );
		exit;
	}

	/**
	 * Aanmelden bij Webshopschool.
	 *
	 * Draait bij het activeren en daarna dagelijks. Dat tweede is niet overbodig:
	 * een site die op 'wacht' stond en later door Joey wordt aangezet, hoort dat
	 * vanzelf te merken zonder dat iemand de plugin uit en aan moet zetten.
	 */
	public static function meld_aan() {
		$kop = array( 'Content-Type' => 'application/json' );
		if ( '' !== self::token() ) {
			$kop['Authorization'] = 'Bearer ' . self::token();
		}
		$verzoek = array(
			'timeout' => 6,
			'headers' => $kop,
			'body'    => wp_json_encode(
				array(
					'site'   => home_url(),
					'naam'   => get_bloginfo( 'name' ),
					'versie' => WSS_AI_VERSIE,
					'bewijs' => self::bewijs(),
				)
			),
		);

		/* Het portaal antwoordt in ~25 ms. Een aanmelding die er langer dan een
		   paar seconden over doet, komt niet meer: de verbinding hangt dan tot de
		   time-out. Dat gebeurde op sommige hosts (13-10-2026: speciaalpresentje,
		   kletskouz, miepdejonge, kleinpietje, uniekestoffen). Een retry van een
		   halve seconde na een time-out van 15 s hielp niet, want ook de tweede
		   poging bleef hangen; een verse verbinding lukt meestal wel. Daarom een
		   korte time-out per poging en tot drie pogingen, in plaats van twee keer
		   15 s. Een HTTP-antwoord, ook een foutstatus, is geen verbindingsfout en
		   wordt niet herhaald. Lukt het toch niet, dan plannen we zelf een nieuwe
		   poging in, zodat een sync niet tot de volgende dag stil blijft. */
		$antwoord = null;
		/* Zonder sleutel belt de server eerst terug om de code te controleren, en
		   die krijgt daar vijf seconden voor. Dan is zes te krap. */
		$wachttijden = '' === self::token() ? array( 12, 12 ) : array( 6, 6, 10 );
		foreach ( $wachttijden as $poging => $wacht ) {
			$verzoek['timeout'] = $wacht;
			if ( $poging > 0 ) {
				usleep( 500000 * $poging );
			}
			$antwoord = wp_remote_post( self::api() . '/registreer', $verzoek );
			if ( ! is_wp_error( $antwoord ) ) {
				break;
			}
		}

		if ( is_wp_error( $antwoord ) ) {
			/* De sleutel die er al staat NIET weggooien. Een storing van een minuut
			   mag geen werkende koppeling wissen. */
			update_option( self::OPTIE_UITLEG, __( 'We konden Webshopschool even niet bereiken.', 'wss-ai' ) );
			self::plan_nieuwe_poging();
			return false;
		}
		delete_transient( 'wss_ai_meld_pogingen' );

		$data = json_decode( wp_remote_retrieve_body( $antwoord ), true );
		if ( ! is_array( $data ) || empty( $data['ok'] ) || empty( $data['data']['token'] ) ) {
			/* Zegt de server waarom het niet lukte, dan is dat nuttiger dan onze
			   eigen algemene regel. */
			$reden = is_array( $data ) && ! empty( $data['error'] ) && is_string( $data['error'] )
				? sanitize_text_field( $data['error'] )
				: __( 'Het aanmelden gaf een onverwacht antwoord.', 'wss-ai' );
			update_option( self::OPTIE_UITLEG, $reden );
			return false;
		}

		update_option( self::OPTIE_TOKEN, (string) $data['data']['token'] );
		update_option( self::OPTIE_STATUS, (string) $data['data']['status'] );
		update_option( self::OPTIE_UITLEG, (string) $data['data']['uitleg'] );

		/* Welke onderdelen Webshopschool voor deze webshop heeft uitgezet. We
		   verbergen die dan; de echte weigering staat op de server. Zou dat hier
		   het enige slot zijn, dan was het geen slot maar een gordijn.
		   Ontbreekt het veld HELEMAAL (een onvolledig of oud antwoord), dan laten
		   we staan wat er stond -- anders zet een halve aanmelding een module die
		   Joey bewust had uitgezet zomaar weer aan, en dat kost geld. Noemt de
		   server het veld wel, met een lege lijst erin, dan is dat een echte
		   keuze ("niets uitgezet") en volgen we die. */
		$was_uit = get_option( self::OPTIE_UIT, array() );
		if ( array_key_exists( 'modulesUit', $data['data'] ) && is_array( $data['data']['modulesUit'] ) ) {
			$uit = array_values( array_filter( array_map( 'sanitize_key', $data['data']['modulesUit'] ) ) );
			update_option( self::OPTIE_UIT, $uit );
		} else {
			$uit = is_array( $was_uit ) ? $was_uit : array();
		}

		/* En de andere kant op: onderdelen die alleen draaien als ze met zoveel
		   woorden zijn aangezet. Ontbreekt het veld HELEMAAL, dan blijft staan
		   wat er stond: een incompleet antwoord mag een werkende nieuwsbrief niet
		   in één keer uitzetten zonder dat iemand dat koos. Zegt de server
		   expliciet "niets" (het veld is er, met een lege lijst erin), dan is dat
		   wel een echte keuze en volgen we die -- dat is de veilige kant bij een
		   nieuwe, nog onbekende webshop. */
		$was = get_option( self::OPTIE_AAN, array() );
		if ( array_key_exists( 'modulesAan', $data['data'] ) && is_array( $data['data']['modulesAan'] ) ) {
			$aan = array_values( array_filter( array_map( 'sanitize_key', $data['data']['modulesAan'] ) ) );
			update_option( self::OPTIE_AAN, $aan );
		} else {
			$aan = is_array( $was ) ? $was : array();
		}

		/* Of dit een beheerklant is en wat er deze maand nog aan tegoed is. Zegt
		   de server hier niets over, dan blijft staan wat er stond: zie de
		   uitleg bij WSS_AI_Budget::onthoud(). */
		if ( isset( $data['data']['budget'] ) ) {
			WSS_AI_Budget::onthoud( $data['data']['budget'] );
		}

		/* Gaat de nieuwsbrief uit, dan moet de terugkerende verzendtaak ook echt
		   stoppen. Die blijft anders staan in Action Scheduler en verstuurt over
		   vijf minuten gewoon weer een ronde. */
		if ( is_array( $was ) && in_array( 'nieuwsbrief', $was, true ) && ! in_array( 'nieuwsbrief', $aan, true ) ) {
			WSS_AI_Mailer::stilzetten();
		}
		return true;
	}

	/**
	 * Na een mislukte aanmelding over vijf minuten nog eens proberen, via
	 * WP-Cron. Hooguit zes keer achter elkaar, zodat een portaal dat echt plat
	 * ligt niet eindeloos wordt aangeroepen.
	 */
	public static function plan_nieuwe_poging() {
		$n = (int) get_transient( 'wss_ai_meld_pogingen' );
		if ( $n >= 6 || wp_next_scheduled( 'wss_ai_meld_aan_opnieuw' ) ) {
			return;
		}
		set_transient( 'wss_ai_meld_pogingen', $n + 1, HOUR_IN_SECONDS );
		wp_schedule_single_event( time() + 5 * MINUTE_IN_SECONDS, 'wss_ai_meld_aan_opnieuw' );
	}

	/**
	 * Iets aan de server vragen.
	 *
	 * Geeft de tekst terug, of een WP_Error met een uitlegbare reden. Nooit een
	 * kale `false`: de klant hoort te horen wat er aan de hand is.
	 */
	public static function vraag( $pad, $body, $wachttijd = 90 ) {
		if ( ! self::is_actief() ) {
			return new WP_Error( 'niet-actief', self::uitleg() ? self::uitleg() : __( 'Je webshop is nog niet gekoppeld.', 'wss-ai' ) );
		}

		/* Heeft de winkel gekozen voor zijn eigen ChatGPT, dan zeggen we dat bij
		   elk verzoek dat daarop kan lopen. Eén plek, zodat de teksten, de
		   fotostudio en de bulkactie het allemaal vanzelf meekrijgen. */
		if ( is_array( $body ) && self::eigen_ai() && self::kan_eigen_ai( $pad ) ) {
			$body['ai'] = 'eigen';
			if ( '/foto/genereer' === $pad && isset( $body['bron'] ) ) {
				$body['formaat'] = self::formaat_van( $body['bron'] );
			}
			/* Het eigen ChatGPT is trager dan onze beeldmaker: geef het de tijd. */
			if ( '/seo' !== $pad ) {
				$wachttijd = max( (int) $wachttijd, 300 );
				if ( function_exists( 'set_time_limit' ) ) {
					@set_time_limit( 330 ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
				}
			}
		}

		$antwoord = wp_remote_post(
			self::api() . $pad,
			array(
				/* Ruim: een tekst schrijven duurt bij een lang product tientallen
				   seconden, en een time-out halverwege kost wel de credits. Een
				   foto duurt nog langer; die geeft zijn eigen wachttijd mee. */
				'timeout' => max( 15, (int) $wachttijd ),
				'headers' => array(
					'Content-Type'  => 'application/json',
					'Authorization' => 'Bearer ' . self::token(),
					/* Zodat het beheerpaneel bij Webshopschool weet op welke versie
					   deze webshop draait. Het aanmelden gebeurt maar één keer per
					   dag, dus zonder dit stond daar na een update nog dagenlang de
					   oude versie. */
					'X-WSS-Versie'  => WSS_AI_VERSIE,
				),
				'body'    => wp_json_encode( $body ),
			)
		);

		if ( is_wp_error( $antwoord ) ) {
			return new WP_Error( 'geen-verbinding', __( 'We konden Webshopschool niet bereiken. Probeer het zo nog eens.', 'wss-ai' ) );
		}

		$data = json_decode( wp_remote_retrieve_body( $antwoord ), true );
		if ( ! is_array( $data ) ) {
			return new WP_Error( 'onleesbaar', __( 'Er kwam een onverwacht antwoord terug.', 'wss-ai' ) );
		}
		/* Het bijgewerkte tegoed reist mee met het antwoord, ook als het verzoek
		   geweigerd is. Zo klopt de meter meteen na een tekst of een foto, in
		   plaats van pas bij de volgende aanmelding tien minuten later. */
		if ( isset( $data['budget'] ) ) {
			WSS_AI_Budget::onthoud( $data['budget'] );
		}

		if ( empty( $data['ok'] ) ) {
			$fout = ! empty( $data['error'] ) ? (string) $data['error'] : __( 'Dit lukte niet.', 'wss-ai' );
			/* Zegt de server dat we niet aanstaan, dan onthouden we dat -- anders
			   blijft de knop uitnodigen tot iets dat toch niet werkt. */
			if ( 403 === (int) wp_remote_retrieve_response_code( $antwoord ) ) {
				update_option( self::OPTIE_STATUS, 'wacht' );
				update_option( self::OPTIE_UITLEG, $fout );
			}
			/* De rest van het antwoord gaat mee als foutgegevens. De verzendkant
			   heeft dat nodig: weigert Amazon een adres omdat het ooit hard is
			   gebounced, dan staat dat in een veld en niet in de tekst, en dat
			   signaal willen we onderweg niet kwijtraken. */
			return new WP_Error( 'geweigerd', $fout, is_array( $data ) ? $data : null );
		}

		return isset( $data['data'] ) ? $data['data'] : array();
	}

	/**
	 * Het onthouden lijstje weggooien.
	 *
	 * Nodig na een update van de plugin. De lijst met taken en motoren komt van
	 * de server en wordt een uur bewaard, maar dat lijstje overleeft een update:
	 * je draait dan de nieuwe plugin met de mogelijkheden van de oude, ziet een
	 * knop niet verschijnen die er wel is, en denkt dat de update niet werkte.
	 * Dat is precies wat er gebeurde bij het uitbrengen van "Variant maken".
	 */
	/**
	 * Iets ophalen bij Webshopschool.
	 *
	 * Geeft de inhoud terug, of een WP_Error met een uitlegbare reden. Nooit een
	 * lege lijst bij een fout: "er is niets" en "we konden het niet ophalen" zijn
	 * twee verschillende dingen, en het eerste tonen terwijl het tweede waar is
	 * verklaart niets en verkoopt niets.
	 */
	public static function vraag_get( $pad, $wachttijd = 20 ) {
		if ( ! self::is_actief() ) {
			return new WP_Error( 'niet-actief', self::uitleg() ? self::uitleg() : __( 'Je webshop is nog niet gekoppeld.', 'wss-ai' ) );
		}

		$antwoord = wp_remote_get(
			self::api() . $pad,
			array(
				'timeout' => max( 10, (int) $wachttijd ),
				'headers' => array(
					'Authorization' => 'Bearer ' . self::token(),
					'X-WSS-Versie'  => WSS_AI_VERSIE,
				),
			)
		);
		if ( is_wp_error( $antwoord ) ) {
			return new WP_Error( 'onbereikbaar', __( 'We konden Webshopschool even niet bereiken.', 'wss-ai' ) );
		}

		$data = json_decode( wp_remote_retrieve_body( $antwoord ), true );
		if ( ! is_array( $data ) || empty( $data['ok'] ) ) {
			$fout = is_array( $data ) && ! empty( $data['error'] )
				? (string) $data['error']
				: __( 'Er kwam een onverwacht antwoord terug.', 'wss-ai' );
			return new WP_Error( 'antwoord', $fout );
		}

		return isset( $data['data'] ) && is_array( $data['data'] ) ? $data['data'] : array();
	}

	public static function vergeet_opties() {
		delete_transient( 'wss_ai_foto_opties' );
		delete_transient( 'wss_ai_fotomodellen' );
		delete_transient( 'wss_ai_upgrades' );
		delete_transient( 'wss_ai_afzender' );
		delete_transient( 'wss_ai_eigen_stand' );
	}

	/**
	 * Van welk adres deze webshop mag mailen, en of dat al rond is.
	 *
	 * Het instellen gebeurt bij Webshopschool: daar wordt het domein bij Amazon
	 * aangemeld en worden de DNS-regels gezet. Hier halen we alleen op hoe ver
	 * dat staat, zodat de winkelier het kan zien zonder te hoeven bellen.
	 *
	 * Tien minuten onthouden. Dit verandert hooguit een paar keer in het leven
	 * van een webshop, en dan hoeft niet elke schermlading erom te vragen.
	 *
	 * Lukt het ophalen niet, dan komt er 'onbekend' terug en GEEN verzonnen
	 * stand. "We konden het niet ophalen" en "het is nog niet geregeld" zijn
	 * twee verschillende dingen, en het tweede tonen terwijl het eerste waar is
	 * stuurt iemand op pad voor een probleem dat er niet is.
	 *
	 * @return array { stand, domein, afzender }
	 */
	public static function afzender() {
		$onthouden = get_transient( 'wss_ai_afzender' );
		if ( is_array( $onthouden ) ) {
			return $onthouden;
		}

		$leeg = array( 'stand' => 'onbekend', 'domein' => '', 'afzender' => '' );

		if ( ! self::is_actief() ) {
			return $leeg;
		}

		$uit = self::vraag_get( '/afzender', 15 );
		if ( is_wp_error( $uit ) || ! is_array( $uit ) ) {
			return $leeg;
		}

		$standen = array( 'geen', 'wacht', 'gelukt', 'mislukt' );
		$stand   = isset( $uit['stand'] ) ? sanitize_key( $uit['stand'] ) : '';

		$antwoord = array(
			'stand'    => in_array( $stand, $standen, true ) ? $stand : 'onbekend',
			'domein'   => isset( $uit['domein'] ) ? sanitize_text_field( $uit['domein'] ) : '',
			'afzender' => isset( $uit['afzender'] ) ? sanitize_email( $uit['afzender'] ) : '',
		);

		set_transient( 'wss_ai_afzender', $antwoord, 10 * MINUTE_IN_SECONDS );
		return $antwoord;
	}

	/**
	 * Wat de fotostudio kan: welke taken er zijn en welke AI ze kan uitvoeren.
	 *
	 * Die lijsten staan bij Webshopschool en niet in deze plugin, zodat een nieuw
	 * of beter model bij iedereen tegelijk verschijnt zonder dat er een update
	 * langs alle webshops moet.
	 *
	 * Een uur onthouden. Lukt het ophalen niet, dan komen er LEGE lijsten terug
	 * en geen verzonnen standaardlijst: de beheerpagina hoort te zeggen dat het
	 * niet gelukt is, in plaats van keuzes te tonen die er misschien niet zijn.
	 */
	private static function foto_opties() {
		$onthouden = get_transient( 'wss_ai_foto_opties' );
		if ( is_array( $onthouden ) ) {
			return $onthouden;
		}
		$leeg = array( 'taken' => array(), 'motoren' => array() );
		if ( ! self::is_actief() ) {
			return $leeg;
		}

		$antwoord = wp_remote_get(
			self::api() . '/foto/opties',
			array(
				'timeout' => 15,
				'headers' => array( 'Authorization' => 'Bearer ' . self::token() ),
			)
		);
		if ( is_wp_error( $antwoord ) ) {
			return $leeg;
		}
		$data = json_decode( wp_remote_retrieve_body( $antwoord ), true );
		if ( ! is_array( $data ) || empty( $data['ok'] ) || empty( $data['data'] ) ) {
			return $leeg;
		}

		$uit = array( 'taken' => array(), 'motoren' => array() );
		foreach ( array( 'taken', 'motoren' ) as $soort ) {
			foreach ( (array) ( isset( $data['data'][ $soort ] ) ? $data['data'][ $soort ] : array() ) as $m ) {
				if ( empty( $m['key'] ) ) {
					continue;
				}
				$uit[ $soort ][] = array(
					'key'           => sanitize_key( $m['key'] ),
					'label'         => isset( $m['label'] ) ? sanitize_text_field( $m['label'] ) : $m['key'],
					'hint'          => isset( $m['hint'] ) ? sanitize_text_field( $m['hint'] ) : '',
					'gemeten'       => ! empty( $m['gemeten'] ),
					'gebruiktStijl' => ! empty( $m['gebruiktStijl'] ),
				);
			}
		}
		set_transient( 'wss_ai_foto_opties', $uit, HOUR_IN_SECONDS );
		return $uit;
	}

	public static function fototaken() {
		$o = self::foto_opties();
		return $o['taken'];
	}

	public static function fotomotoren() {
		$o = self::foto_opties();
		return $o['motoren'];
	}
}

add_action( 'wss_ai_meld_aan_opnieuw', array( 'WSS_AI_Koppeling', 'meld_aan' ) );
add_action( 'init', array( 'WSS_AI_Koppeling', 'beantwoord_bewijs' ), 0 );
