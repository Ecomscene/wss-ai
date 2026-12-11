<?php
/**
 * Werken met Bennie: Bennie in je eigen WordPress.
 *
 * WAT DIT IS
 * Rechtsonder in wp-admin staat Bennie, en op de site zelf staat in de
 * adminbalk "Werken met Bennie" (zoals "Bewerken met Elementor"). Daar opent een
 * venster met de pagina waar je bent en een chat. Je vraagt Bennie iets, hij
 * doet het op je site, en de pagina ernaast laat het resultaat zien.
 *
 * Het is dezelfde Bennie als op WhatsApp: wat je hier vraagt weet hij daar ook,
 * en andersom. Hij werkt op je EIGEN ChatGPT-abonnement (gekoppeld op
 * platform.collegaonline.nl), nooit op het tegoed van Webshopschool.
 *
 * WAT ER HIER GEBEURT EN WAT NIET
 * Deze plugin is alleen het venster. Het denkwerk en het werk op de site
 * gebeuren bij Webshopschool, net als bij een appje. Er staat hier geen
 * sleutel, geen token en geen opdracht aan een AI.
 *
 * Wat hier wel gebeurt: een gemaakte afbeelding op het product zetten. Dat is
 * dezelfde stap als in de fotostudio, en pas als jij op de knop drukt.
 *
 * WIE HET ZIET
 * Alleen beheerders (manage_options), en alleen als Webshopschool de module
 * voor deze webshop heeft aangezet. Een bezoeker van de winkel merkt er niets
 * van: er wordt op de voorkant niets geladen voor wie geen beheerder is.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class WSS_AI_Bennie {

	const NONCE = 'wss_ai_bennie';

	/** Welke nieuwsberichten deze beheerder al gezien heeft (gebruikersmeta). */
	const GELEZEN = 'wss_ai_bennie_nieuws_gelezen';

	/** Het nieuws van Webshopschool, even onthouden. */
	const NIEUWS = 'wss_ai_bennie_nieuws';

	/** In dit venster draait de pagina zelf; daar hoort geen tweede Bennie in. */
	const FRAME = 'wss_bennie_frame';

	public static function init() {
		/* Staat de module uit, dan haken we nergens aan. Zie de fotostudio. */
		if ( ! WSS_AI_Koppeling::module_aan( 'bennie' ) ) {
			return;
		}
		add_action( 'admin_bar_menu', array( __CLASS__, 'adminbalk' ), 90 );
		add_action( 'wp_enqueue_scripts', array( __CLASS__, 'laden' ) );
		add_action( 'admin_enqueue_scripts', array( __CLASS__, 'laden' ) );
		add_filter( 'show_admin_bar', array( __CLASS__, 'balk_in_venster' ), PHP_INT_MAX );
		add_action( 'admin_head', array( __CLASS__, 'beheer_in_venster' ) );

		add_action( 'wp_ajax_wss_ai_bennie_stand', array( __CLASS__, 'ajax_stand' ) );
		add_action( 'wp_ajax_wss_ai_bennie_vraag', array( __CLASS__, 'ajax_vraag' ) );
		add_action( 'wp_ajax_wss_ai_bennie_antwoord', array( __CLASS__, 'ajax_antwoord' ) );
		add_action( 'wp_ajax_wss_ai_bennie_beeld', array( __CLASS__, 'ajax_beeld' ) );
		add_action( 'wp_ajax_wss_ai_bennie_beeld_zetten', array( __CLASS__, 'ajax_beeld_zetten' ) );
		add_action( 'wp_ajax_wss_ai_bennie_gelezen', array( __CLASS__, 'ajax_gelezen' ) );
	}

	/** Mag deze gebruiker Bennie zien? */
	public static function mag() {
		return is_user_logged_in() && current_user_can( 'manage_options' ) && WSS_AI_Koppeling::is_actief();
	}

	/** Draaien we in het voorbeeldvenster van Bennie zelf? */
	private static function in_venster() {
		return isset( $_GET[ self::FRAME ] ); // phpcs:ignore WordPress.Security.NonceVerification
	}

	/** In het voorbeeldvenster geen adminbalk: die staat al buiten het venster. */
	public static function balk_in_venster( $toon ) {
		return self::in_venster() ? false : $toon;
	}

	/**
	 * In wp-admin laat WordPress de adminbalk altijd zien, en het menu staat er
	 * ook. In het venster wil je alleen de inhoud: menu en balk staan er al
	 * omheen (Joey 11-12: anders zie je een dubbel dashboard).
	 */
	public static function beheer_in_venster() {
		if ( ! self::in_venster() ) {
			return;
		}
		echo '<style id="wss-bennie-venster-stijl">' . self::VENSTER_CSS . '</style>' . "\n"; // phpcs:ignore WordPress.Security.EscapeOutput
	}

	/** Wat er in het venster weg moet. bennie.js zet hetzelfde na elke navigatie. */
	const VENSTER_CSS = 'html,html.wp-toolbar{margin-top:0!important;padding-top:0!important}#wpadminbar,#adminmenumain,#adminmenuback,#adminmenuwrap,#wpfooter,#screen-meta-links,.wss-bennie,.wss-bennie-laag{display:none!important}#wpcontent,#wpfooter{margin-left:0!important}@media screen and (max-width:782px){#wpbody{padding-top:0!important}}';

	/* ---------------- waar je bent ---------------- */

	/**
	 * Op welk bericht of product staat de beheerder? 0 als het geen los
	 * bericht is (een overzicht, het dashboard, een archief).
	 */
	private static function huidig_bericht() {
		if ( is_admin() ) {
			global $pagenow;
			if ( in_array( $pagenow, array( 'post.php', 'post-new.php' ), true ) ) {
				$post = get_post();
				return $post ? (int) $post->ID : 0;
			}
			return 0;
		}
		return is_singular() ? (int) get_queried_object_id() : 0;
	}

	/** Wat Bennie over de huidige pagina meekrijgt. Gegevens, geen opdracht. */
	private static function pagina() {
		$id    = self::huidig_bericht();
		$soort = '';
		$titel = '';
		if ( $id ) {
			$type  = get_post_type_object( get_post_type( $id ) );
			$soort = $type ? $type->labels->singular_name : get_post_type( $id );
			$titel = get_the_title( $id );
		} elseif ( ! is_admin() ) {
			if ( function_exists( 'is_shop' ) && is_shop() ) {
				$soort = __( 'Winkelpagina', 'wss-ai' );
			} elseif ( is_front_page() ) {
				$soort = __( 'Homepagina', 'wss-ai' );
			} elseif ( is_category() || is_tag() || is_tax() ) {
				$term  = get_queried_object();
				$soort = __( 'Categorie', 'wss-ai' );
				$titel = $term && isset( $term->name ) ? $term->name : '';
			}
		}
		if ( ! $titel ) {
			$titel = is_admin() ? get_admin_page_title() : wp_get_document_title();
		}
		$scherm = '';
		if ( is_admin() && function_exists( 'get_current_screen' ) ) {
			$s      = get_current_screen();
			$scherm = $s ? $s->id : '';
		}
		$url = ( is_ssl() ? 'https://' : 'http://' ) . ( isset( $_SERVER['HTTP_HOST'] ) ? sanitize_text_field( wp_unslash( $_SERVER['HTTP_HOST'] ) ) : '' )
			. ( isset( $_SERVER['REQUEST_URI'] ) ? esc_url_raw( wp_unslash( $_SERVER['REQUEST_URI'] ) ) : '' );

		return array(
			'url'     => remove_query_arg( array( '_wpnonce', self::FRAME ), $url ),
			'titel'   => wp_strip_all_tags( (string) $titel ),
			'soort'   => (string) $soort,
			'post_id' => $id,
			'kant'    => is_admin() ? 'beheer' : 'voorkant',
			'scherm'  => $scherm,
			/* Op de site: het adres waar een bezoeker dit bericht ziet. */
			'link'    => $id && 'publish' === get_post_status( $id ) ? get_permalink( $id ) : '',
			'product' => $id && 'product' === get_post_type( $id ) && current_user_can( 'edit_post', $id ),
			'fotos'   => self::fotos( $id ),
		);
	}

	/**
	 * De foto's van dit product, om er een te kiezen als vertrekpunt voor een
	 * nieuwe afbeelding. Leeg als het geen product is.
	 */
	private static function fotos( $id ) {
		if ( ! $id || 'product' !== get_post_type( $id ) || ! current_user_can( 'edit_post', $id ) ) {
			return array();
		}
		$uit = array();
		foreach ( array_slice( WSS_AI_Fotostudio::eigen_afbeeldingen( $id ), 0, 10 ) as $foto ) {
			$klein = wp_get_attachment_image_url( $foto, 'thumbnail' );
			if ( $klein ) {
				$uit[] = array( 'id' => (int) $foto, 'klein' => $klein );
			}
		}
		return $uit;
	}

	/* ---------------- de knop en het icoon ---------------- */

	public static function adminbalk( $balk ) {
		if ( is_admin() || self::in_venster() || ! self::mag() ) {
			return;
		}
		$nieuw = self::aantal_nieuw();
		$balk->add_node(
			array(
				'id'    => 'wss-bennie',
				'title' => '<span class="wss-bennie-balkicoon" aria-hidden="true"></span>'
					. esc_html__( 'Werken met Bennie', 'wss-ai' )
					. ( $nieuw ? ' <span class="wss-bennie-balkteller">' . (int) $nieuw . '</span>' : '' ),
				'href'  => '#wss-bennie',
				'meta'  => array( 'class' => 'wss-bennie-balk' ),
			)
		);
	}

	public static function laden() {
		if ( self::in_venster() || ! self::mag() ) {
			return;
		}
		/* Op de voorkant alleen met een adminbalk: daar zit de knop. */
		if ( ! is_admin() && ! is_admin_bar_showing() ) {
			return;
		}
		$url = plugins_url( 'assets/', WSS_AI_BESTAND );
		wp_enqueue_style( 'wss-ai-bennie', $url . 'bennie.css', array(), WSS_AI_VERSIE );
		wp_enqueue_script( 'wss-ai-bennie', $url . 'bennie.js', array(), WSS_AI_VERSIE, true );

		$gebruiker = wp_get_current_user();
		$nieuws    = self::nieuws();
		wp_localize_script(
			'wss-ai-bennie',
			'wssBennie',
			array(
				'ajax'     => admin_url( 'admin-ajax.php' ),
				'nonce'    => wp_create_nonce( self::NONCE ),
				'avatar'   => $url . 'bennie.jpg',
				'kant'     => is_admin() ? 'beheer' : 'voorkant',
				'pagina'   => self::pagina(),
				'frame'    => self::FRAME,
				'vensterCss' => self::VENSTER_CSS,
				'naam'     => $gebruiker ? $gebruiker->display_name : '',
				'nieuws'   => $nieuws,
				'gelezen'  => self::gelezen(),
				'platform' => WSS_AI_Eigen_AI::PLATFORM,
			)
		);
	}

	/* ---------------- nieuws ---------------- */

	/**
	 * Het nieuws van Webshopschool. Een half uur onthouden, en een mislukte
	 * poging tien minuten: dit wordt op elke beheerpagina gelezen, en een
	 * trage verbinding mag wp-admin niet ophouden.
	 */
	public static function nieuws() {
		$onthouden = get_transient( self::NIEUWS );
		if ( is_array( $onthouden ) ) {
			return $onthouden;
		}
		$uit    = WSS_AI_Koppeling::vraag_get( '/bennie/nieuws', 4 );
		$nieuws = array();
		if ( ! is_wp_error( $uit ) && isset( $uit['nieuws'] ) && is_array( $uit['nieuws'] ) ) {
			foreach ( $uit['nieuws'] as $n ) {
				if ( empty( $n['id'] ) || empty( $n['titel'] ) ) {
					continue;
				}
				$nieuws[] = array(
					'id'    => sanitize_key( $n['id'] ),
					'datum' => isset( $n['datum'] ) ? sanitize_text_field( $n['datum'] ) : '',
					'titel' => sanitize_text_field( $n['titel'] ),
					'tekst' => isset( $n['tekst'] ) ? sanitize_textarea_field( $n['tekst'] ) : '',
					'link'  => isset( $n['link'] ) ? esc_url_raw( $n['link'] ) : '',
				);
			}
			set_transient( self::NIEUWS, $nieuws, 30 * MINUTE_IN_SECONDS );
		} else {
			set_transient( self::NIEUWS, $nieuws, 10 * MINUTE_IN_SECONDS );
		}
		return $nieuws;
	}

	private static function gelezen() {
		$g = get_user_meta( get_current_user_id(), self::GELEZEN, true );
		return is_array( $g ) ? array_values( array_map( 'sanitize_key', $g ) ) : array();
	}

	private static function aantal_nieuw() {
		$gelezen = self::gelezen();
		$n       = 0;
		foreach ( self::nieuws() as $bericht ) {
			if ( ! in_array( $bericht['id'], $gelezen, true ) ) {
				$n++;
			}
		}
		return $n;
	}

	/* ---------------- ajax ---------------- */

	/** Elke ajax-aanroep begint hier: nonce, beheerder, koppeling. */
	private static function poort() {
		check_ajax_referer( self::NONCE, 'nonce' );
		if ( ! self::mag() ) {
			wp_send_json_error( array( 'error' => __( 'Je hebt hier geen toegang toe.', 'wss-ai' ) ), 403 );
		}
	}

	public static function ajax_stand() {
		self::poort();
		$uit = WSS_AI_Koppeling::vraag_get( '/bennie/stand', 15 );
		if ( is_wp_error( $uit ) ) {
			wp_send_json_error( array( 'error' => $uit->get_error_message() ) );
		}
		wp_send_json_success( $uit );
	}

	public static function ajax_vraag() {
		self::poort();
		$tekst = isset( $_POST['tekst'] ) ? sanitize_textarea_field( wp_unslash( $_POST['tekst'] ) ) : '';
		if ( '' === trim( $tekst ) ) {
			wp_send_json_error( array( 'error' => __( 'Schrijf eerst wat je wilt vragen.', 'wss-ai' ) ) );
		}
		$pagina = isset( $_POST['pagina'] ) ? json_decode( wp_unslash( $_POST['pagina'] ), true ) : array(); // phpcs:ignore WordPress.Security.ValidatedSanitizedInput
		$pagina = is_array( $pagina ) ? $pagina : array();
		$gebruiker = wp_get_current_user();

		$uit = WSS_AI_Koppeling::vraag(
			'/bennie/bericht',
			array(
				'tekst'     => mb_substr( $tekst, 0, 6000 ),
				'gebruiker' => $gebruiker ? $gebruiker->display_name : '',
				'pagina'    => array(
					'url'     => isset( $pagina['url'] ) ? esc_url_raw( $pagina['url'] ) : '',
					'titel'   => isset( $pagina['titel'] ) ? sanitize_text_field( $pagina['titel'] ) : '',
					'soort'   => isset( $pagina['soort'] ) ? sanitize_text_field( $pagina['soort'] ) : '',
					'post_id' => isset( $pagina['post_id'] ) ? absint( $pagina['post_id'] ) : 0,
					'kant'    => isset( $pagina['kant'] ) && 'beheer' === $pagina['kant'] ? 'beheer' : 'voorkant',
					'scherm'  => isset( $pagina['scherm'] ) ? sanitize_key( $pagina['scherm'] ) : '',
				),
			),
			20
		);
		if ( is_wp_error( $uit ) ) {
			$data = $uit->get_error_data();
			wp_send_json_error(
				array(
					'error'  => $uit->get_error_message(),
					'lopend' => is_array( $data ) && ! empty( $data['lopend'] ) ? sanitize_text_field( $data['lopend'] ) : '',
				)
			);
		}
		wp_send_json_success( $uit );
	}

	public static function ajax_antwoord() {
		self::poort();
		$id = isset( $_POST['id'] ) ? sanitize_text_field( wp_unslash( $_POST['id'] ) ) : '';
		if ( ! preg_match( '/^[a-f0-9-]{36}$/', $id ) ) {
			wp_send_json_error( array( 'error' => __( 'Die vraag ken ik niet.', 'wss-ai' ) ) );
		}
		$uit = WSS_AI_Koppeling::vraag_get( '/bennie/bericht/' . rawurlencode( $id ), 15 );
		if ( is_wp_error( $uit ) ) {
			wp_send_json_error( array( 'error' => $uit->get_error_message(), 'tijdelijk' => true ) );
		}
		wp_send_json_success( $uit );
	}

	public static function ajax_gelezen() {
		self::poort();
		$ids     = isset( $_POST['ids'] ) ? array_map( 'sanitize_key', (array) wp_unslash( $_POST['ids'] ) ) : array(); // phpcs:ignore WordPress.Security.ValidatedSanitizedInput
		$gelezen = array_values( array_unique( array_merge( self::gelezen(), array_filter( $ids ) ) ) );
		update_user_meta( get_current_user_id(), self::GELEZEN, array_slice( $gelezen, -100 ) );
		wp_send_json_success( array( 'gelezen' => $gelezen ) );
	}

	/**
	 * Een afbeelding laten maken bij een product, op de eigen ChatGPT.
	 *
	 * We beginnen bij een foto die bij dit product hoort (de hoofdfoto of een
	 * galerijfoto), om dezelfde reden als in de fotostudio: anders zou een
	 * verzoek met een willekeurig nummer elke afbeelding uit de mediabibliotheek
	 * naar buiten kunnen sturen.
	 */
	public static function ajax_beeld() {
		self::poort();
		$post_id = isset( $_POST['post'] ) ? absint( $_POST['post'] ) : 0;
		if ( ! $post_id || 'product' !== get_post_type( $post_id ) || ! current_user_can( 'edit_post', $post_id ) ) {
			wp_send_json_error( array( 'error' => __( 'Je mag dit product niet bewerken.', 'wss-ai' ) ) );
		}
		$opdracht = isset( $_POST['opdracht'] ) ? sanitize_textarea_field( wp_unslash( $_POST['opdracht'] ) ) : '';
		if ( '' === trim( $opdracht ) ) {
			wp_send_json_error( array( 'error' => __( 'Vertel eerst wat voor afbeelding je wilt, bijvoorbeeld: op een houten tafel bij daglicht.', 'wss-ai' ) ) );
		}
		$eigen   = WSS_AI_Fotostudio::eigen_afbeeldingen( $post_id );
		$bron_id = isset( $_POST['bron'] ) ? absint( $_POST['bron'] ) : 0;
		if ( ! in_array( $bron_id, $eigen, true ) ) {
			$bron_id = $eigen ? $eigen[0] : 0;
		}
		if ( ! $bron_id ) {
			wp_send_json_error( array( 'error' => __( 'Dit product heeft nog geen foto. Zet er eerst een foto bij; die gebruik ik als vertrekpunt.', 'wss-ai' ) ) );
		}
		$beeld = WSS_AI_Fotostudio::beeld_klaar( $bron_id );
		if ( ! $beeld ) {
			wp_send_json_error( array( 'error' => __( 'De foto van dit product kon niet gelezen worden.', 'wss-ai' ) ) );
		}
		if ( function_exists( 'set_time_limit' ) ) {
			@set_time_limit( 330 ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		}
		$uit = WSS_AI_Koppeling::vraag(
			'/bennie/beeld',
			array(
				'bron'      => $beeld,
				'opdracht'  => mb_substr( $opdracht, 0, 800 ),
				'productId' => $post_id,
				'formaat'   => self::formaat( $bron_id ),
			),
			300
		);
		if ( is_wp_error( $uit ) ) {
			wp_send_json_error( array( 'error' => $uit->get_error_message() ) );
		}
		wp_send_json_success(
			array(
				'id'   => isset( $uit['id'] ) ? sanitize_text_field( (string) $uit['id'] ) : '',
				'url'  => isset( $uit['url'] ) ? esc_url_raw( (string) $uit['url'] ) : '',
				'mime' => isset( $uit['mime'] ) ? sanitize_text_field( (string) $uit['mime'] ) : 'image/png',
			)
		);
	}

	/** De verhouding van de bronfoto, zodat de galerij niet verspringt. */
	private static function formaat( $attachment_id ) {
		$meta = wp_get_attachment_metadata( $attachment_id );
		if ( empty( $meta['width'] ) || empty( $meta['height'] ) ) {
			return '1:1';
		}
		$r       = $meta['width'] / $meta['height'];
		$opties  = array( '1:1' => 1, '4:5' => 0.8, '3:4' => 0.75, '2:3' => 2 / 3, '4:3' => 4 / 3, '3:2' => 1.5 );
		$beste   = '1:1';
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
	 * De gemaakte afbeelding op het product zetten: als hoofdfoto of in de
	 * galerij. Hetzelfde als "gebruiken" in de fotostudio (zie
	 * WSS_AI_Fotostudio::ajax_toepassen); die is hier niet aan te roepen omdat
	 * hij alleen bestaat als de module Afbeeldingen aanstaat.
	 */
	public static function ajax_beeld_zetten() {
		self::poort();
		$post_id = isset( $_POST['post'] ) ? absint( $_POST['post'] ) : 0;
		if ( ! $post_id || 'product' !== get_post_type( $post_id ) || ! current_user_can( 'edit_post', $post_id ) ) {
			wp_send_json_error( array( 'error' => __( 'Je mag dit product niet bewerken.', 'wss-ai' ) ) );
		}
		if ( ! current_user_can( 'upload_files' ) ) {
			wp_send_json_error( array( 'error' => __( 'Je mag geen bestanden uploaden.', 'wss-ai' ) ) );
		}
		$doel = isset( $_POST['doel'] ) && 'galerij' === $_POST['doel'] ? 'galerij' : 'hoofd';
		$url  = isset( $_POST['url'] ) ? esc_url_raw( wp_unslash( $_POST['url'] ) ) : '';

		/* Alleen van ons eigen adres downloaden; anders haalt deze server elk
		   bestand van internet binnen dat iemand hem voorlegt. */
		if ( ! $url || 0 !== strpos( $url, WSS_AI_Koppeling::api() . '/foto/bestand/' ) ) {
			wp_send_json_error( array( 'error' => __( 'Dat adres klopt niet.', 'wss-ai' ) ) );
		}

		require_once ABSPATH . 'wp-admin/includes/file.php';
		require_once ABSPATH . 'wp-admin/includes/media.php';
		require_once ABSPATH . 'wp-admin/includes/image.php';

		$tijdelijk = download_url( $url, 60 );
		if ( is_wp_error( $tijdelijk ) ) {
			wp_send_json_error( array( 'error' => __( 'De afbeelding kon niet opgehaald worden. Probeer het zo nog eens.', 'wss-ai' ) ) );
		}
		$mime      = isset( $_POST['mime'] ) ? sanitize_text_field( wp_unslash( $_POST['mime'] ) ) : 'image/png';
		$extensies = array( 'image/png' => 'png', 'image/webp' => 'webp', 'image/jpeg' => 'jpg' );
		$ext       = isset( $extensies[ $mime ] ) ? $extensies[ $mime ] : 'png';
		$naam      = sanitize_file_name( get_the_title( $post_id ) );
		$naam      = ( $naam ? $naam : 'product' ) . '-' . gmdate( 'Ymd-His' ) . '.' . $ext;

		$id = media_handle_sideload( array( 'name' => $naam, 'tmp_name' => $tijdelijk ), $post_id, get_the_title( $post_id ) );
		if ( is_wp_error( $id ) ) {
			wp_delete_file( $tijdelijk );
			wp_send_json_error( array( 'error' => __( 'De afbeelding kon niet in je mediabibliotheek gezet worden.', 'wss-ai' ) ) );
		}

		$galerij = array_filter( array_map( 'absint', explode( ',', (string) get_post_meta( $post_id, '_product_image_gallery', true ) ) ) );
		if ( 'galerij' === $doel ) {
			$galerij[] = (int) $id;
		} else {
			/* De oude hoofdfoto gaat naar de galerij in plaats van uit beeld te
			   verdwijnen; zie de fotostudio. */
			$oude = (int) get_post_thumbnail_id( $post_id );
			if ( $oude && $oude !== (int) $id ) {
				$galerij[] = $oude;
			}
			set_post_thumbnail( $post_id, $id );
		}
		update_post_meta( $post_id, '_product_image_gallery', implode( ',', array_values( array_unique( $galerij ) ) ) );

		wp_send_json_success(
			array(
				'attachment' => (int) $id,
				'doel'       => $doel,
			)
		);
	}
}
