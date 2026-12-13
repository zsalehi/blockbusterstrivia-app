import type { DemoQuestion } from "./demo-game"

// Demo questions for the How to play page: 4 Islamic and 4 general, difficulty 1, from the
// 2024–25 question bank (answers verbatim). The wrong choices were written for the demo and
// always start with the same letter, so you have to know the answer, not just the letter.
export const DEMO_QUESTIONS: DemoQuestion[] = [
  { letter: "I", question: "What I is the sacred state a Muslim must enter to perform Hajj?", answer: "Ihram", wrong: ["Iftar", "Istikhara"] },
  { letter: "A", question: "What A is the title given to Imam Ali (A) meaning ‘Lion of God’?", answer: "Asadullah", wrong: ["Abu Talib", "Amirul Mu’mineen"] },
  { letter: "M", question: "What M is the name of the Prophet mentioned most in the Quran by name?", answer: "Musa", wrong: ["Muhammad", "Mikail"] },
  { letter: "C", question: "What C is the animal that taught Qabeel how to bury his murdered brother?", answer: "Crow", wrong: ["Camel", "Cat"] },
  { letter: "O", question: "What O is the name of the city that houses the parliament building of Canada?", answer: "Ottawa", wrong: ["Ontario", "Oshawa"] },
  { letter: "S", question: "What S is the most expensive spice in the world?", answer: "Saffron", wrong: ["Sumac", "Sesame"] },
  { letter: "B", question: "What B is the number system that uses only the symbols 0 and 1?", answer: "Binary", wrong: ["Boolean", "Byte"] },
  { letter: "H", question: "What H is the Japanese city that was also the victim of an atomic bomb dropped by the United States?", answer: "Hiroshima", wrong: ["Hokkaido", "Hamamatsu"] },
]
