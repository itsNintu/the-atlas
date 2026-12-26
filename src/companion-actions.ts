// An action such as “painted” can mark a past event on its own.
export const pastAction=/^(?:[a-z]{3,}ed|gave|brought|took|sent|left|taught|told|wrote|sang|kept|bought|sold|lent|lost|made|broke|went|came|wound|held|fell|spoke|woke)$/;
// Do not confuse a request or offer mentioning the right verb with
// a report that a particular actor did the work.
export const past:Readonly<Record<string,string>>={
  build:"built",cut:"cut",draw:"drew",drive:"drove",find:"found",hang:"hung",hear:"heard",hide:"hid",lay:"laid",
  meet:"met",put:"put",ride:"rode",run:"ran",see:"saw",set:"set",slide:"slid",tear:"tore",throw:"threw",teach:"taught",
  bring:"brought",buy:"bought",choose:"chose",give:"gave",keep:"kept",leave:"left",lend:"lent",make:"made",
  pay:"paid",read:"read",sell:"sold",send:"sent",spend:"spent",take:"took",wear:"wore",win:"won",write:"wrote",
};
// A request phrased in the past cannot date a report with an
// unchanged present-tense verb like "put" or "read".
const irregularPast=new Set(Object.entries(past).flatMap(([verb,form])=>form===verb ? [] : [form]));
export const completedAction=(word:string)=>pastAction.test(word) || irregularPast.has(word);
