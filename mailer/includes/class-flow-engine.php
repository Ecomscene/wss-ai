<?php
/**
 * Flow engine: WooCommerce triggers + Action Scheduler wiring.
 *
 * - order_placed flows start when the checkout has created the order
 * - order_paid flows start when the payment came through
 * - order_completed flows start on woocommerce_order_status_completed
 * - abandoned_cart flows start via the recurring cart check (15 min)
 * - subscriber_added flows start zodra iemand nieuw op de lijst komt
 * - account_created flows start zodra er een klantaccount wordt aangemaakt
 * - the queue processor runs every 5 minutes, plus een extra ronde direct
 *   achter een volle ronde aan zolang er nog post klaarstaat
 * - ingeplande nieuwsbrieven gaan op hun moment via een losse wekker, en
 *   anders bij de eerstvolgende wachtrijronde
 *
 * All recurring work runs through Action Scheduler (ships with
 * WooCommerce), never wp_cron directly.
 *
 * @package WS_Flow_Mailer
 */

defined( 'ABSPATH' ) || exit;

class WSFM_Flow_Engine {

	const HOOK_PROCESS_QUEUE   = 'wsfm_process_queue';
	const HOOK_CHECK_ABANDONED = 'wsfm_check_abandoned_carts';
	const AS_GROUP             = 'wsfm';

	/**
	 * Bronnen van een inschrijving die GEEN flow in gang zetten.
	 *
	 * Een import is geen aanmelding. Wie een bestand van drieduizend adressen
	 * inlaadt, bedoelt niet dat die drieduizend mensen vanavond een
	 * welkomstmail met een kortingscode krijgen over iets waar ze zich jaren
	 * geleden voor hebben aangemeld. Dat is de fout die je bij een verhuizing
	 * naar een nieuw mailpakket maar één keer hoeft te maken.
	 */
	const BRONNEN_ZONDER_FLOW = array( 'import', 'shopify' ); /* shopify: de webhook synct ook bestaande klanten; geen welkomstkorting voor wie al kocht. */

	/**
	 * Register triggers and recurring actions.
	 */
	public static function init() {
		/* Inplannen van nieuwsbrieven: de formulieren en de wekker. Voor de
		   WooCommerce-controle, zodat het formulier altijd een handler heeft. */
		if ( class_exists( 'WSFM_Newsletters' ) ) {
			WSFM_Newsletters::init();
		}

		if ( ! class_exists( 'WooCommerce' ) ) {
			self::init_zonder_woocommerce();
			return;
		}

		WSFM_Cart_Tracking::init();
		WSFM_Cart_Recovery::init();

		/* BESTELLING GEPLAATST
		   Twee haken, want een shop kan twee afrekenpagina's hebben: de oude
		   (checkout_order_processed) en de nieuwe blokken-checkout van
		   WooCommerce (store_api_...). Wie alleen de eerste neemt, mist elke
		   bestelling op een shop met blokken, en dat is niet te zien aan de
		   flow: die staat op actief en doet niets. */
		add_action( 'woocommerce_checkout_order_processed', array( __CLASS__, 'on_order_placed' ) );
		add_action( 'woocommerce_store_api_checkout_order_processed', array( __CLASS__, 'on_order_placed_object' ) );

		/* BESTELLING BETAALD
		   payment_complete is het echte betaalmoment bij een gateway. De twee
		   statushaken erbij zijn het vangnet voor een order die zonder gateway
		   op betaald komt te staan: een overboeking die de winkelier zelf
		   afvinkt, of een gateway die alleen de status zet. Dubbel vuren kan
		   dus, en dat is geen probleem: WSFM_Queue::enqueue_flow zet per flow
		   maar één keer iets in de wachtrij voor dezelfde order. */
		add_action( 'woocommerce_payment_complete', array( __CLASS__, 'on_order_paid' ) );
		add_action( 'woocommerce_order_status_processing', array( __CLASS__, 'on_order_paid' ) );

		add_action( 'woocommerce_order_status_completed', array( __CLASS__, 'on_order_completed' ) );

		/* NIEUWE INSCHRIJVING
		   Onze eigen haak uit WSFM_Subscribers::add(), dus hij vuurt bij elke weg
		   waarlangs iemand op de lijst komt: de popup, het vinkje bij het
		   afrekenen en met de hand toegevoegd. Eén plek, zodat er geen weg kan
		   bijkomen die de welkomstmail overslaat. */
		add_action( 'wsfm_inschrijving_nieuw', array( __CLASS__, 'on_subscriber_added' ), 10, 4 );

		/* NIEUW KLANTACCOUNT
		   Dit is de haak van WooCommerce zelf, dus ook een account dat bij het
		   afrekenen wordt aangemaakt komt hier langs. Prioriteit 20, zodat de
		   voor- en achternaam die WooCommerce op de gebruiker zet er al staan. */
		add_action( 'woocommerce_created_customer', array( __CLASS__, 'on_customer_created' ), 20 );

		add_action( self::HOOK_PROCESS_QUEUE, array( 'WSFM_Queue_Processor', 'process' ) );
		/* De extra ronde doet precies hetzelfde werk; zie WSFM_Queue_Processor. */
		add_action( WSFM_Queue_Processor::HOOK_EXTRA, array( 'WSFM_Queue_Processor', 'process' ) );
		add_action( self::HOOK_CHECK_ABANDONED, array( __CLASS__, 'check_abandoned_carts' ) );

		add_action( 'init', array( __CLASS__, 'schedule_recurring_actions' ) );
	}

	/**
	 * Ensure the two recurring Action Scheduler actions exist.
	 */
	public static function schedule_recurring_actions() {
		if ( ! function_exists( 'as_schedule_recurring_action' ) || ! function_exists( 'as_has_scheduled_action' ) || ! function_exists( 'as_get_scheduled_actions' ) ) {
			return;
		}

		self::zorg_voor_een_reeks( self::HOOK_PROCESS_QUEUE, 5 * MINUTE_IN_SECONDS );
		self::zorg_voor_een_reeks( self::HOOK_CHECK_ABANDONED, 15 * MINUTE_IN_SECONDS );
	}

	/**
	 * Precies een terugkerende reeks per haak: ontbreekt hij, dan inplannen;
	 * staan er meer, dan alles behalve de vroegste annuleren.
	 *
	 * Waarom het vroeger dubbel ging (19 shops, 3-12-2026): dit draait bij elk
	 * paginabezoek. Action Scheduler zet een terugkerende actie eerst op
	 * afgerond en plant pas daarna de volgende. Valt een bezoek precies in dat
	 * gat, dan ziet as_has_scheduled_action niets en start dit een tweede
	 * reeks, terwijl Action Scheduler zijn eigen volgende ook nog neerzet.
	 * Daarom: (1) een reeks die ontbreekt pas inplannen als hij ook bij een
	 * controle van minstens 90 seconden eerder al ontbrak, zodat dat gat van
	 * milliseconden nooit meer telt; (2) een optie als slot, zodat twee
	 * gelijktijdige bezoeken niet allebei inplannen; (3) unique bij Action
	 * Scheduler zelf; (4) wat er toch dubbel staat, ruimt dit zelf op.
	 *
	 * @param string $hook     Haak.
	 * @param int    $interval Interval in seconden.
	 */
	private static function zorg_voor_een_reeks( $hook, $interval ) {
		$wachtend = as_get_scheduled_actions(
			array(
				'hook'     => $hook,
				'group'    => self::AS_GROUP,
				'status'   => 'pending',
				'per_page' => 20,
				'orderby'  => 'date',
				'order'    => 'ASC',
			),
			'ids'
		);
		$wachtend = array_values( array_map( 'intval', (array) $wachtend ) );

		if ( count( $wachtend ) > 1 ) {
			self::annuleer_dubbele( $hook, array_slice( $wachtend, 1 ) );
			return;
		}

		$mist_sinds = 'wsfm_reeks_mist_' . $hook;
		if ( ! empty( $wachtend ) || as_has_scheduled_action( $hook, array(), self::AS_GROUP ) ) {
			if ( false !== get_option( $mist_sinds, false ) ) {
				delete_option( $mist_sinds );
			}
			return;
		}

		/* Ontbreekt nu. Eerst vastleggen en een volgende keer opnieuw kijken. */
		$sinds = (int) get_option( $mist_sinds, 0 );
		if ( ! $sinds ) {
			add_option( $mist_sinds, time(), '', 'no' );
			return;
		}
		if ( time() - $sinds < 90 ) {
			return;
		}

		/* add_option slaagt maar bij een verzoek tegelijk (unieke sleutel). */
		$slot = 'wsfm_reeks_slot_' . $hook;
		if ( ! add_option( $slot, time(), '', 'no' ) ) {
			if ( time() - (int) get_option( $slot, 0 ) < 120 ) {
				return;
			}
			delete_option( $slot );
			if ( ! add_option( $slot, time(), '', 'no' ) ) {
				return;
			}
		}

		if ( ! as_has_scheduled_action( $hook, array(), self::AS_GROUP ) ) {
			/* 6e argument = unique (Action Scheduler 3.6+); oudere versies negeren het. */
			as_schedule_recurring_action( time() + MINUTE_IN_SECONDS, $interval, $hook, array(), self::AS_GROUP, true );
		}
		delete_option( $mist_sinds );
		delete_option( $slot );
	}

	/**
	 * Annuleer dubbele wachtende acties. Een geannuleerde terugkerende actie
	 * plant geen volgende meer in, dus daarmee stopt die hele tweede reeks.
	 *
	 * @param string $hook Haak.
	 * @param int[]  $ids  Te annuleren actie-id's.
	 */
	private static function annuleer_dubbele( $hook, $ids ) {
		if ( ! class_exists( 'ActionScheduler' ) ) {
			return;
		}
		$store = ActionScheduler::store();
		foreach ( $ids as $id ) {
			try {
				$store->cancel_action( (int) $id );
			} catch ( Exception $e ) {
				continue;
			}
		}
		if ( function_exists( 'wc_get_logger' ) ) {
			wc_get_logger()->info( sprintf( 'Dubbele reeks %s opgeruimd: %d actie(s) geannuleerd.', $hook, count( $ids ) ), array( 'source' => 'ws-flow-mailer' ) );
		}
	}

	/**
	 * Remove recurring actions (called on plugin deactivation).
	 */
	public static function unschedule_recurring_actions() {
		wp_clear_scheduled_hook( self::HOOK_PROCESS_QUEUE );
		wp_clear_scheduled_hook( self::HOOK_CHECK_ABANDONED );

		if ( function_exists( 'as_unschedule_all_actions' ) ) {
			as_unschedule_all_actions( self::HOOK_PROCESS_QUEUE, array(), self::AS_GROUP );
			as_unschedule_all_actions( WSFM_Queue_Processor::HOOK_EXTRA, array(), self::AS_GROUP );
			as_unschedule_all_actions( self::HOOK_CHECK_ABANDONED, array(), self::AS_GROUP );
			as_unschedule_all_actions( WSFM_Newsletters::HOOK_GEPLAND, array(), self::AS_GROUP );
		}
	}

	/**
	 * Trigger: de afrekenpagina heeft de order aangemaakt.
	 *
	 * @param int $order_id Order id.
	 */
	public static function on_order_placed( $order_id ) {
		self::enqueue_order_flows( $order_id, 'order_placed' );
	}

	/**
	 * Hetzelfde, maar dan vanuit de blokken-checkout, die het order-OBJECT
	 * meegeeft in plaats van het nummer.
	 *
	 * @param WC_Order|int $order Order.
	 */
	public static function on_order_placed_object( $order ) {
		$order_id = is_object( $order ) && method_exists( $order, 'get_id' ) ? $order->get_id() : (int) $order;
		self::enqueue_order_flows( $order_id, 'order_placed' );
	}

	/**
	 * Trigger: de betaling is binnen.
	 *
	 * @param int $order_id Order id.
	 */
	public static function on_order_paid( $order_id ) {
		self::enqueue_order_flows( $order_id, 'order_paid' );
	}

	/**
	 * Trigger: an order reached the "completed" status.
	 *
	 * @param int $order_id Order id.
	 */
	public static function on_order_completed( $order_id ) {
		self::enqueue_order_flows( $order_id, 'order_completed' );
	}

	/**
	 * Trigger: iemand is nieuw op de inschrijvingenlijst gekomen.
	 *
	 * @param string $email E-mailadres.
	 * @param string $bron  popup | afrekenen | handmatig | import.
	 * @param int    $id    Rij-id in wsfm_subscribers (hier niet gebruikt).
	 * @param string $naam  Voornaam, als we die hebben.
	 */
	public static function on_subscriber_added( $email, $bron = '', $id = 0, $naam = '' ) {
		if ( in_array( (string) $bron, self::BRONNEN_ZONDER_FLOW, true ) ) {
			return;
		}

		self::enqueue_contact_flows( 'subscriber_added', $email, $naam );
	}

	/**
	 * Trigger: er is een klantaccount aangemaakt.
	 *
	 * @param int $customer_id Gebruikers-id.
	 */
	public static function on_customer_created( $customer_id ) {
		$gebruiker = get_userdata( (int) $customer_id );
		if ( ! $gebruiker || ! is_email( $gebruiker->user_email ) ) {
			return;
		}

		$naam = trim( (string) $gebruiker->first_name . ' ' . (string) $gebruiker->last_name );

		self::enqueue_contact_flows( 'account_created', $gebruiker->user_email, $naam );
	}

	/**
	 * Zet elke actieve flow van dit soort in de wachtrij voor deze order.
	 *
	 * @param int    $order_id     Order id.
	 * @param string $trigger_type order_placed | order_paid | order_completed.
	 */
	private static function enqueue_order_flows( $order_id, $trigger_type ) {
		$order_id = (int) $order_id;
		if ( $order_id < 1 || ! function_exists( 'wc_get_order' ) ) {
			return;
		}

		$flows = WSFM_Flows::get_active( $trigger_type );
		if ( empty( $flows ) ) {
			return; // Niets te doen; geen order inlezen voor niets.
		}

		$order = wc_get_order( $order_id );
		if ( ! $order ) {
			return;
		}

		$email = $order->get_billing_email();
		if ( ! is_email( $email ) ) {
			return;
		}

		$eerder = null;
		foreach ( $flows as $flow ) {
			/* Voorwaarde op de flow: eerste bestelling of terugkerende klant. */
			if ( ! empty( $flow->voorwaarde ) ) {
				if ( null === $eerder ) {
					$eerder = WSFM_Flow_Conditions::eerdere_orders_wc( $order );
				}
				if ( ! WSFM_Flow_Conditions::voorwaarde_geldt( $flow, $eerder ) ) {
					continue;
				}
			}

			WSFM_Queue::enqueue_flow(
				$flow,
				array(
					'customer_email' => $email,
					'customer_name'  => trim( $order->get_billing_first_name() . ' ' . $order->get_billing_last_name() ),
					'order_id'       => $order_id,
					'base_timestamp' => time(),
				)
			);
		}
	}

	/**
	 * Zet elke actieve flow van dit soort in de wachtrij voor één persoon.
	 *
	 * Er hangt geen order en geen winkelwagen aan, dus er is ook niets om op te
	 * zoeken: wat de mail nodig heeft komt uit de wachtrij-rij en uit de
	 * inschrijving zelf.
	 *
	 * @param string $trigger_type subscriber_added | account_created.
	 * @param string $email        E-mailadres.
	 * @param string $naam         Naam, als we die hebben.
	 */
	private static function enqueue_contact_flows( $trigger_type, $email, $naam = '' ) {
		$email = strtolower( trim( (string) $email ) );
		if ( ! is_email( $email ) ) {
			return;
		}

		$flows = WSFM_Flows::get_active( $trigger_type );
		if ( empty( $flows ) ) {
			return;
		}

		/* Afgemeld is afgemeld. De verwerker kijkt hier ook naar, maar een rij
		   die toch nooit iets wordt hoort niet in de wachtrij te staan: dan vult
		   het scherm zich met gestopte items bij een shop waar niets mis is. */
		if ( class_exists( 'WSFM_Suppression' ) && WSFM_Suppression::is_suppressed( $email ) ) {
			return;
		}

		foreach ( $flows as $flow ) {
			WSFM_Queue::enqueue_flow(
				$flow,
				array(
					'customer_email' => $email,
					'customer_name'  => $naam,
					'base_timestamp' => time(),
				)
			);
		}
	}

	/**
	 * Recurring check (15 min): find carts whose inactivity passed the
	 * earliest flow threshold and enqueue ALL active abandoned_cart flows
	 * for them. Because scheduled_at is computed from last_activity plus
	 * each flow's own waits, flows with longer waits still fire at the
	 * right moment.
	 */
	public static function check_abandoned_carts() {
		$flows = WSFM_Flows::get_active( 'abandoned_cart' );

		if ( ! empty( $flows ) ) {
			// The earliest first-step wait is the abandonment threshold.
			$threshold = null;
			foreach ( $flows as $flow ) {
				if ( ! empty( $flow->steps ) ) {
					$wait      = max( 1, $flow->steps[0]['wait_minutes'] );
					$threshold = ( null === $threshold ) ? $wait : min( $threshold, $wait );
				}
			}

			if ( null !== $threshold ) {
				foreach ( WSFM_Cart_Tracking::get_abandoned( $threshold ) as $tracking ) {
					self::enqueue_abandoned_cart( $tracking, $flows );
				}
			}
		}

		WSFM_Cart_Tracking::purge_old( 30 );
	}

	/**
	 * Minimaal aantal dagen tussen twee verlaten-winkelwagenruns voor een adres.
	 *
	 * @return int
	 */
	public static function cart_mail_interval_dagen() {
		return max( 1, (int) apply_filters( 'wsfm_cart_mail_interval_dagen', 3 ) );
	}

	/**
	 * Enqueue all active abandoned-cart flows for one tracked cart.
	 *
	 * @param object   $tracking Tracking row.
	 * @param object[] $flows    Active abandoned_cart flows.
	 */
	private static function enqueue_abandoned_cart( $tracking, array $flows ) {
		// Belt and braces: skip when an order arrived between the flag
		// update and this run.
		if ( WSFM_Flow_Conditions::has_ordered_since( $tracking->customer_email, $tracking->last_activity ) ) {
			WSFM_Cart_Tracking::mark_queued( $tracking->id );
			return;
		}

		/* Betaalde, wachtende of in-de-wacht-order op dit adres in de afgelopen
		   dagen: dan is dit geen verlaten wagen. Bij Mollie verandert de wagen
		   nog na de order, waardoor de vlag hierboven niet genoeg is. */
		if ( WSFM_Flow_Conditions::recent_besteld( $tracking->customer_email ) ) {
			WSFM_Cart_Tracking::mark_queued( $tracking->id );
			return;
		}

		/* Eigen shopdomein: testorders en personeel, geen klanten. */
		if ( WSFM_Flow_Conditions::is_eigen_domein( $tracking->customer_email ) ) {
			WSFM_Cart_Tracking::mark_queued( $tracking->id );
			return;
		}

		/* Maximaal een run per adres per paar dagen, hoeveel wagens iemand ook
		   achterlaat. */
		if ( WSFM_Queue::recent_cart_run_for_email( $tracking->customer_email, self::cart_mail_interval_dagen() ) ) {
			WSFM_Cart_Tracking::mark_queued( $tracking->id );
			return;
		}

		$base = strtotime( get_gmt_from_date( $tracking->last_activity ) );

		foreach ( $flows as $flow ) {
			/* Nooit een wagen van voor het moment dat DEZE flow is aangezet. */
			$aan = WSFM_Flows::geactiveerd_op( $flow->id );
			if ( '' !== $aan && $tracking->last_activity < $aan ) {
				continue;
			}

			WSFM_Queue::enqueue_flow(
				$flow,
				array(
					'customer_email' => $tracking->customer_email,
					'customer_name'  => $tracking->customer_name,
					'cart_hash'      => $tracking->cart_hash,
					'base_timestamp' => $base,
				)
			);
		}

		WSFM_Cart_Tracking::mark_queued( $tracking->id );
	}

	/**
	 * Een kale WordPress zonder WooCommerce (de nieuwsbrief-WP bij een
	 * Shopify-winkel): de flow-motor draait dan op wp-cron, want Action Scheduler
	 * komt met WooCommerce mee en is er niet.
	 *
	 * Alleen als de Shopify-koppeling aanstaat. Zonder koppeling en zonder
	 * WooCommerce is er geen bron voor flows en verandert er niets.
	 *
	 * LET OP: wp-cron gaat alleen af als er bezoek is. Op een stille site hoort er
	 * een echte cron op de server te staan die wp-cron.php elke paar minuten aanroept.
	 */
	private static function init_zonder_woocommerce() {
		if ( ! class_exists( 'WSFM_Shopify' ) || ! WSFM_Shopify::aan() ) {
			return;
		}

		add_filter( 'cron_schedules', array( __CLASS__, 'cron_schedules' ) );
		add_action( self::HOOK_PROCESS_QUEUE, array( 'WSFM_Queue_Processor', 'process' ) );
		add_action( self::HOOK_CHECK_ABANDONED, array( __CLASS__, 'check_abandoned_carts' ) );
		add_action( 'init', array( __CLASS__, 'plan_cron' ) );
	}

	/**
	 * @param array $schemas Bestaande ritmes.
	 * @return array
	 */
	public static function cron_schedules( $schemas ) {
		$schemas['wsfm_5min']  = array(
			'interval' => 5 * MINUTE_IN_SECONDS,
			'display'  => 'Elke 5 minuten (WS Flow Mailer)',
		);
		$schemas['wsfm_15min'] = array(
			'interval' => 15 * MINUTE_IN_SECONDS,
			'display'  => 'Elke 15 minuten (WS Flow Mailer)',
		);
		return $schemas;
	}

	/**
	 * De twee terugkerende taken inplannen als ze er nog niet staan.
	 */
	public static function plan_cron() {
		if ( ! wp_next_scheduled( self::HOOK_PROCESS_QUEUE ) ) {
			wp_schedule_event( time() + MINUTE_IN_SECONDS, 'wsfm_5min', self::HOOK_PROCESS_QUEUE );
		}
		if ( ! wp_next_scheduled( self::HOOK_CHECK_ABANDONED ) ) {
			wp_schedule_event( time() + MINUTE_IN_SECONDS, 'wsfm_15min', self::HOOK_CHECK_ABANDONED );
		}
	}
}
