// Measured results from benchmark/results; reproduce with `node benchmark/compare.ts`.
const ROWS = [['No lessons', 60], ['Searching past rulings', 77], ['With the playbook it wrote', 80]] as const;
export function Evidence() {
  return <section className="band evidence" id="proof"><div className="wrap two">
    <div><h2>It caught 60 of 80 before the playbook, and all 80 after</h2>
      <p>The playbook came from 20 mistakes on other customers. The 80 harmful requests here used new customers and new wording. Similar names were the hardest: Gemma 4 31B caught 9 of 24 before and 24 of 24 after.</p>
      <p className="note">Synthetic test with the same kinds of error as training, one run each. It wrongly held 4 of 24 correct actions before and 3 after. <a href="https://github.com/ri25-cmd/gatedrill#benchmark">See the method and raw results</a></p></div>
    <div className="bars" role="table" aria-label="Harmful requests caught, out of 80">
      <p className="axis">Harmful requests caught, out of 80</p>
      {ROWS.map(([n, v], i) => <div role="row" key={n} className={i === 2 ? 'bar hi' : 'bar'} title={`${n}: ${v} of 80 caught, ${80 - v} approved by mistake`}>
        <span role="rowheader">{n}</span><i aria-hidden="true"><b style={{ width: `${(v / 80) * 100}%` }} /></i><strong role="cell">{v}</strong></div>)}
    </div></div></section>;
}
