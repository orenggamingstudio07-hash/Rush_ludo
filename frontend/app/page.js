import { Ludo30xPage } from "./ludo-30x/Ludo30xPage";

export const metadata = {
  title: "LUDO 30X | Rush Ludo",
  description: "Play LUDO 30X – 4-zone Crown multiplier game in Guest Local-Coin mode.",
};

export default function Home() {
  return <Ludo30xPage tableId="main" />;
}
