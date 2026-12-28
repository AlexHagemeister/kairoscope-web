import { FIRST_GALAXIES, FIRST_STARS, HOTTER_THAN_THE_SUN, LIGHT_IS_FREE } from "../beginning";
import { DAY_SECONDS } from "../time";
import { after, yearsAfter } from "./dates";
import type { HistoryItem } from "./types";

const OBSERVABLE = { title: "Observable universe, Wikipedia", url: "https://en.wikipedia.org/wiki/Observable_universe" };
const CHRONOLOGY = { title: "Chronology of the universe, Wikipedia", url: "https://en.wikipedia.org/wiki/Chronology_of_the_universe" };
const COOLING = {
  title: "Big-Bang cosmology, Particle Data Group",
  url: "https://pdg.lbl.gov/2024/reviews/rpp2024-rev-bbang-cosmology.pdf",
};

/**
 * The first billion years, dated by how long after the Big Bang they were.
 *
 * How sure science is differs, and the sentences say so where it matters. The light set free with the
 * first atoms has been seen, and so has the galaxy. From a second on, the amounts of helium and
 * hydrogen there are today, and that light, agree closely with the theory. The first stars and the
 * first molecule are expected, and have not been seen for certain. What came before a millionth of a second is a
 * guess, or closer to the Big Bang than any zoom can show, so it is only in the Big Bang's own words.
 *
 * Six dates are our own sums from the figures in their sources, and history.test.ts does them again:
 * the three widths, the air, the Sun's heart, and the X-rays.
 */
export const firstMoments: HistoryItem[] = [
  {
    id: "big-bang",
    name: "The Big Bang",
    text: "The universe we know unfolds from a hot, dense beginning, perhaps just after a burst of growth far too brief to show on this line.",
    // The line starts here. How long ago that was is uncertain by 20 million years.
    start: after(0, 0, "13.8 billion years ago"),
    end: null,
    importance: 1,
    source: { title: "Age of the universe, Wikipedia (Planck 2018)", url: "https://en.wikipedia.org/wiki/Age_of_the_universe" },
  },
  {
    id: "hydrogen-nuclei",
    name: "Hydrogen's heart forms",
    text: "Tiny particles called quarks lock into protons, and one proton alone is the heart of a hydrogen atom, still missing its electron.",
    start: after(3e-6, 24e-6, "about a hundred-thousandth of a second after the Big Bang"),
    end: null,
    importance: 2,
    source: CHRONOLOGY,
  },
  {
    id: "matter-remains",
    name: "Matter wins, just barely",
    text: "Protons and antiprotons destroy each other, but about one proton in a billion is left over, and nobody knows why.",
    start: after(0.1e-3, 1e-3, "in the first thousandth of a second after the Big Bang"),
    end: null,
    importance: 3,
    source: { title: "Brief history of the universe, UCLA", url: "https://www.astro.ucla.edu/~wright/BBhistory.html" },
  },
  {
    id: "next-star-wide",
    name: "All we see, to the next star",
    text: "The space that holds every galaxy we can see today would still fit between the Sun and the nearest star.",
    start: after(0.04, 0.065, "about a twentieth of a second after the Big Bang"),
    end: null,
    importance: 4,
    source: OBSERVABLE,
  },
  {
    id: "neutrinos",
    name: "Ghost particles break free",
    text: "Neutrinos, which slip through almost anything, begin to fly free, and millions from this moment should be inside you now.",
    start: after(0.1, 2, "about a second after the Big Bang"),
    end: null,
    importance: 3,
    source: {
      title: "Neutrinos in cosmology, Particle Data Group",
      url: "https://pdg.lbl.gov/2024/reviews/rpp2024-rev-neutrinos-in-cosmology.pdf",
    },
  },
  {
    id: "antimatter-gone",
    name: "Antimatter is all but gone",
    text: "Electrons and their antimatter twins destroy each other and turn to light, and about one electron in a billion is left.",
    start: after(5, 25, "about 15 seconds after the Big Bang"),
    end: null,
    importance: 4,
    source: { title: "Big Bang chronology, Georgia State University", url: "https://hyperphysics.gsu.edu/hbase/Astro/bbcloc.html" },
  },
  {
    id: "helium-nuclei",
    name: "Helium's heart forms",
    text: "For a few minutes all of space is one furnace, and it makes most of the helium there is today.",
    start: after(3 * 60, 5 * 60, "3 to 5 minutes after the Big Bang"),
    end: null,
    importance: 2,
    source: { title: "Cosmic history, NASA", url: "https://science.nasa.gov/universe/overview/" },
  },
  {
    id: "thinner-than-air",
    name: "Thinner than air",
    text: "A roomful of space, filled mostly with light, now weighs less than a roomful of air.",
    start: after(4.5 * 3600, 6 * 3600, "about 5 hours after the Big Bang"),
    end: null,
    importance: 4,
    source: COOLING,
  },
  {
    id: "cooler-than-the-sun",
    name: "Cooler than the Sun's heart",
    text: "For more than a week everywhere was hotter than the middle of the Sun, and space has been cooling ever since.",
    start: after((HOTTER_THAN_THE_SUN - 1) * DAY_SECONDS, (HOTTER_THAN_THE_SUN + 1) * DAY_SECONDS, "about 9 days after the Big Bang"),
    end: null,
    importance: 4,
    source: COOLING,
  },
  {
    id: "milky-way-wide",
    name: "All we see, one galaxy wide",
    text: "The space that holds every galaxy we can see today would now fit across this one.",
    start: yearsAfter(0.6, 1.4, "about a year after the Big Bang"),
    end: null,
    importance: 3,
    source: OBSERVABLE,
  },
  {
    id: "glow-softens",
    name: "The X-ray glow softens",
    text: "A human lifetime in, the light filling space, once mostly X-rays, is mostly ultraviolet, and it is cooling still.",
    start: yearsAfter(50, 90, "about 70 years after the Big Bang"),
    end: null,
    importance: 4,
    source: COOLING,
  },
  {
    id: "andromeda-wide",
    name: "All we see, out to Andromeda",
    text: "The space that holds every galaxy we can see today would reach only as far as Andromeda, our nearest large neighbor.",
    start: yearsAfter(450, 650, "about 550 years after the Big Bang"),
    end: null,
    importance: 4,
    source: OBSERVABLE,
  },
  {
    id: "first-electrons-caught",
    name: "Helium catches an electron",
    text: "It is now cool enough for helium to hold on to one electron, the first step from bare nuclei to whole atoms.",
    start: yearsAfter(15_000, 21_000, "about 18,000 years after the Big Bang"),
    end: null,
    importance: 4,
    source: CHRONOLOGY,
  },
  {
    id: "matter-outweighs-light",
    name: "Matter outweighs light",
    text: "Light and neutrinos weighed more until now, when matter, most of it dark, takes over, and its pull will build the galaxies.",
    start: yearsAfter(50_000, 54_000, "about 52,000 years after the Big Bang"),
    end: null,
    importance: 3,
    source: { title: "Some times in standard cosmology (2024)", url: "https://arxiv.org/abs/2411.07703" },
  },
  {
    id: "first-molecule",
    name: "The first molecule",
    text: "Helium and a hydrogen nucleus should have made the first bond, a pairing since found in the gas around a dying star.",
    start: yearsAfter(100_000, 300_000, "between 100,000 and 300,000 years after the Big Bang"),
    end: null,
    importance: 3,
    source: CHRONOLOGY,
  },
  {
    id: "hydrogen-atoms",
    name: "The first hydrogen atoms",
    text: "Bare protons, there almost from the start, catch electrons and keep them, and the light this sets free is the oldest ever seen.",
    start: yearsAfter(LIGHT_IS_FREE - 90_000, LIGHT_IS_FREE + 90_000, "about 380,000 years after the Big Bang"),
    end: null,
    importance: 1,
    source: {
      title: "Planck and the cosmic microwave background, ESA",
      url: "https://www.esa.int/Science_Exploration/Space_Science/Planck/Planck_and_the_cosmic_microwave_background",
    },
  },
  {
    id: "room-temperature",
    name: "Space is as warm as a room",
    text: "The glow left in space is as warm as a mild spring day, everywhere at once, with no one anywhere to feel it.",
    start: yearsAfter(14e6, 16e6, "about 15 million years after the Big Bang"),
    end: null,
    importance: 3,
    source: { title: "The habitable epoch of the early universe (2014)", url: "https://arxiv.org/abs/1312.0613" },
  },
  {
    id: "first-stars",
    name: "The first stars",
    text: "Gas gathers until it shines, and inside those stars the first carbon, oxygen, and iron should have been made.",
    start: yearsAfter(FIRST_STARS, 250e6, "between 100 and 250 million years after the Big Bang"),
    end: null,
    importance: 2,
    source: {
      title: "What were the first stars like, NASA",
      url: "https://science.nasa.gov/mission/webb/science-overview/science-explainers/what-were-the-first-stars-like",
    },
  },
  {
    // The record as of 2026-12-27. When it falls, change the date, the words, and the source.
    id: "early-galaxy",
    name: "The earliest galaxy yet seen",
    text: "It is already shining, far brighter than most models predicted, and its light has taken nearly all of time to reach us.",
    start: yearsAfter(FIRST_GALAXIES - 10e6, FIRST_GALAXIES + 10e6, "about 280 million years after the Big Bang"),
    end: null,
    importance: 4,
    source: {
      title: "Webb pushes closer to the Big Bang, NASA",
      url: "https://science.nasa.gov/missions/webb/nasa-webb-pushes-boundaries-of-observable-universe-closer-to-big-bang/",
    },
  },
  {
    id: "clear-space",
    name: "The last haze lifts",
    text: "Light from young stars has broken apart nearly all the hydrogen between the galaxies, and space is clear, as it is now.",
    start: yearsAfter(0.9e9, 1.1e9, "about a billion years after the Big Bang"),
    end: null,
    importance: 5,
    source: { title: "Cosmic history, NASA", url: "https://science.nasa.gov/universe/overview/" },
  },
];
