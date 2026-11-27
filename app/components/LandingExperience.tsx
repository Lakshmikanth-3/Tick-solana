"use client";

import Link from "next/link";
import { ArrowUpRight, Fingerprint, IdentificationCard, Timer, Trophy } from "@phosphor-icons/react";
import { useRef, useState } from "react";
import { motion, useMotionValueEvent, useReducedMotion, useScroll, useTransform } from "motion/react";
import { Brand } from "@/components/Brand";
import DotGrid from "@/components/DotGrid";
import { openAuth } from "@/lib/authSession";
import { useTickWallet } from "@/lib/useTickWallet";
import { LiveStats } from "@/components/LiveStats";


/* The whole journey, in the order someone actually does it. Every line is true of the product
   as deployed; nothing here describes something that is not built. */
const STEPS = [
  {
    Icon: Fingerprint,
    kicker: "Takes seconds",
    title: "Sign up.",
    copy: "Email, Google, a passkey or a wallet. No seed phrase. Devnet tokens and the SOL for fees are on us.",
  },
  {
    Icon: Timer,
    kicker: "Thirty seconds",
    title: "Call the window.",
    copy: "Will the price be above this number when the window closes? Above or below, from ten cents, on a strike every client computes the same way.",
  },
  {
    Icon: Trophy,
    kicker: "No house",
    title: "Split the pot.",
    copy: "Parimutuel: the side that called it right shares what the other side staked, less 2% of profit. Nobody takes the other side of your trade.",
  },
  {
    Icon: IdentificationCard,
    kicker: "Anyone can do it",
    title: "Settle it yourself.",
    copy: "Settlement is permissionless and pays a bounty. One side only? The market voids and every stake comes back.",
  },
] as const;

/**
 * The landing page's way in. Signed out it opens the sign-up dialog; signed in there is nothing to
 * sign up to, so it goes to the terminal.
 */
function Cta({ signedIn, className, children, signedInLabel = "Open the terminal" }: { signedIn: boolean; className: string; children: React.ReactNode; signedInLabel?: string }) {
  if (signedIn) return <Link href="/trade" className={className}>{signedInLabel} <ArrowUpRight weight="bold" /></Link>;
  return <button type="button" className={className} onClick={() => openAuth("signup")}>{children} <ArrowUpRight weight="bold" /></button>;
}

export function LandingExperience() {
  const { account } = useTickWallet();
  const signedIn = !!account;
  const reduceMotion = useReducedMotion();
  const { scrollY, scrollYProgress } = useScroll();

  // The navbar is transparent while the hero is in focus and becomes a floating capsule once
  // the hero has scrolled away. The threshold is the hero's own height, so it holds at any
  // screen size; a little before the bottom edge, so the change lands as the hero leaves.
  const heroRef = useRef<HTMLElement>(null);
  const [capsule, setCapsule] = useState(false);
  useMotionValueEvent(scrollY, "change", (y) => setCapsule(y > (heroRef.current?.offsetHeight ?? 700) - 90));
  const heroY = useTransform(scrollYProgress, [0, 0.34], [0, reduceMotion ? 0 : 90]);
  const heroScale = useTransform(scrollYProgress, [0, 0.3], [1, reduceMotion ? 1 : 1.07]);
  const heroOpacity = useTransform(scrollYProgress, [0, 0.32], [1, 0.3]);

  return (
    <div className="landing-shell">
      <header className={`landing-nav ${capsule ? "is-capsule" : ""}`}>
        <div className="landing-nav-bar">
          <Brand />
          <nav aria-label="Primary navigation">
            <a href="#how">How it works</a><a href="#why">Why Tick</a><Link href="/trade">Trade</Link><Link href="/markets">Markets</Link><Link href="/leaderboard">Leaderboard</Link>
            <Cta signedIn={signedIn} className="landing-nav-cta" signedInLabel="Trade">Sign up</Cta>
          </nav>
        </div>
      </header>
      <main>
        <section ref={heroRef} className="landing-hero" aria-labelledby="landing-title">
          <motion.div className="landing-hero-media" style={{ y: heroY, scale: heroScale, opacity: heroOpacity }} aria-hidden="true">
            {/* Interactive dot field. It listens on the window, so the pointer moves it even
                over the headline and buttons; the canvas itself never takes clicks. Reduced
                motion is handled inside: no swell, no stretch, no shock, no intro. */}
            <DotGrid
              className="landing-dots"
              baseColor="#28301f"
              activeColor="#d8f35f"
              // No spreading circle while the page loads: the grid is simply there.
              intro={false}
              // No shockwave when the page is clicked; the dots only follow the pointer.
              clickShock={false}
              // Spacing from React Bits' "Dense" preset, for a tighter field.
              dotSize={3}
              gap={10}
              // Starts from React Bits' "Calm" preset, softened further so the pointer only
              // nudges the field: a weaker push, near-critical damping so dots glide back
              // without overshooting, a slower return, little stretching or swelling, and
              // less neighbour coupling so a nudge does not ripple across the grid.
              strength={0.2}
              bounce={0.1}
              tension={0.2}
              returnDuration={1.8}
              swell={0.2}
              stretch={0.05}
              glow={0.25}
              fade={0.5}
            />
          </motion.div>
          <div className="landing-hero-scrim" aria-hidden="true" />
          <motion.div className="landing-hero-content" initial={reduceMotion ? false : { opacity: 0, y: 22 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.75, ease: [0.22, 1, 0.36, 1] }}>
            <span className="hero-logo" aria-hidden="true"><span className="brand-mark"><i /><i /><i /></span></span>
            <h1 id="landing-title">Thirty seconds.<br /><em>Call it.</em></h1>
            <p className="landing-lede">
              Call the next thirty seconds on SOL, BTC or ETH. The side that gets it right splits the pot. Settled by a Solana program against a Pyth price, with no order book: the pools are the market.
            </p>
            <div className="landing-actions">
              <Cta signedIn={signedIn} className="landing-primary">Start trading</Cta>
              <Link href="/trade" className="landing-secondary">See a live market <ArrowUpRight weight="bold" /></Link>
            </div>
            <LiveStats />
          </motion.div>
          <p className="landing-claim">A prediction market that <em>settles every thirty seconds</em></p>
        </section>


        <section className="landing-why" id="why">
          <motion.div className="landing-section-head" initial={reduceMotion ? false : { opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.4 }}>
            <p>Why Tick</p><h2>Trading is better when your friends are keeping score.</h2>
          </motion.div>
          <ol className="steps">
            {STEPS.map((step, index) => (
              <motion.li
                key={step.title}
                initial={reduceMotion ? false : { opacity: 0, y: 26 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.4 }}
                transition={{ duration: 0.5 }}
              >
                <div className="step-rail" aria-hidden="true">
                  <span className="step-num">{index + 1}</span>
                </div>
                <div className="step-body">
                  <p className="step-kicker"><step.Icon weight="duotone" /> {step.kicker}</p>
                  <h3>{step.title}</h3>
                  <p className="step-copy">{step.copy}</p>
                </div>
              </motion.li>
            ))}
          </ol>
          <div className="steps-cta">
            <p>No application. No minimum. Bring whoever you like.</p>
            <Cta signedIn={signedIn} className="landing-primary">Start trading</Cta>
          </div>
        </section>

        <section className="landing-close" id="agents">
          <p>An AI agent can play it too</p>
          <h2>Five rounds.<br /><em>Every call on chain.</em></h2>
          <p>The agent gets its own devnet wallet and calls above or below. The server signs within fixed limits, and every round has a proof page.</p>
          <a className="landing-secondary" href="/byte-game.md">Read the game manifest <ArrowUpRight weight="bold" /></a>
        </section>

        <section className="landing-close">
          <p>Thirty-second markets on crypto and equities, settled on Solana.</p>
          <h2>Thirty seconds.<br />One call.<br /><em>Settled on chain.</em></h2>
          <Cta signedIn={signedIn} className="landing-primary">Start trading</Cta>
        </section>
      </main>
      <footer className="landing-footer">
        <Brand />
        <nav className="landing-legal" aria-label="Legal">
          <Link href="/terms">Terms</Link><Link href="/privacy">Privacy</Link>
        </nav>
      </footer>
    </div>
  );
}
