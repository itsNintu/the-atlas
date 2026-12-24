// Deterministic offline multinomial logistic regression. Callers pass their
// own synthetic training examples. Shuffling changes the order of this array.
type Sample={label:number; index:number[]; values:number[]};
type Schedule={
  width:number; labels:number; epochs:number; step:number; penalty:number;
  seed:number; average?:number;
};

export function fit(rows:Sample[], {width,labels,epochs,step,penalty,seed,average=1}:Schedule) {
  const logits=new Float64Array(labels);
  const weights=new Float64Array(width*labels);
  const totals=average>1 ? new Float64Array(weights.length) : null;
  for (let epoch=0;epoch<epochs;epoch++) {
    for (let i=rows.length-1;i>0;i--) {
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const j=Math.floor((i+1)*(seed/4294967296));
      [rows[i],rows[j]]=[rows[j],rows[i]];
    }
    const rate=step/(1+4*(epoch/epochs)**2);
    const decay=Math.exp(-rate*penalty);
    for (let i=0;i<weights.length;i++) weights[i]*=decay;
    for (const {label,index,values} of rows) {
      logits.fill(0);
      for (let i=0;i<index.length;i++) {
        const offset=index[i]*labels, value=values[i];
        for (let k=0;k<labels;k++) logits[k]+=weights[offset+k]*value;
      }
      let peak=logits[0];
      for (let k=1;k<labels;k++) peak=Math.max(peak,logits[k]);
      let sum=0;
      for (let k=0;k<labels;k++) sum+=logits[k]=Math.exp(logits[k]-peak);
      for (let k=0;k<labels;k++) logits[k]/=sum;
      logits[label]-=1;
      for (let i=0;i<index.length;i++) {
        const offset=index[i]*labels, update=values[i]*rate;
        for (let k=0;k<labels;k++) weights[offset+k]-=logits[k]*update;
      }
    }

    // The sum allows a single quantization step before the final division.
    if (totals && epoch>=epochs-average)
      for (let i=0;i<weights.length;i++) totals[i]+=weights[i];
  }
  return totals ?? weights;
}
