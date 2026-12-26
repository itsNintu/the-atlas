import {expect,test} from "bun:test";
import {passageRelevant} from "../src/companion-passages.ts";

test("distinguish the buyer, purchased object and price on either side of a sale",()=>{
  const ask="What did we buy at the village fair?";
  for(const report of [
    "We used the brass bell that we bought at the village fair.",
    "We went to the village fair and managed to buy a blue kite.",
    "We won the bidding on a carving at the village fair.",
    "At the village fair the potter sold us two cups and showed us how to glaze them.",
    "Our only purchase at the village fair was a chess set.",
    "The wool rug at the village fair cost us twenty dollars.",
  ]) expect(passageRelevant(ask,report),report).toBe(true);
  for(const report of [
    "At the village fair the potter never sold us a bowl.",
    "At the village fair the potter sold my cousin a bowl.",
    "We went to the village fair and Simone managed to buy a blue kite.",
    "We went to the village fair and managed to buy a blue kite at the county fair.",
    "We won a trophy for best cake at the village fair.",
    "We picked up a free leaflet at the village fair.",
    "The trip to the village fair cost us two hours.",
    "The trip to the village fair cost us less than 20 minutes.",
    "The jug at the village fair cost us less than ten dollars, but I was mistaken.",
    "We paid for the one thing we bought at the village fair.",
    "The only thing we bought at the village fair was on sale.",
    "Our only purchase at the village fair was expensive.",
  ]) expect(passageRelevant(ask,report),report).toBe(false);
});

test("a payment, price or beneficiary can follow ‘for’",()=>{
  const ask="What did I buy for the garden at the spring sale?";
  for(const report of [
    "I paid six dollars for a pear tree at the spring sale. It is in the garden now.",
    "I bought a sprinkler for half price at the spring sale to use in the garden.",
    "I bought a watering can for our garden at the spring sale.",
  ]) expect(passageRelevant(ask,report),report).toBe(true);
  for(const report of [
    "I bought a table for the kitchen at the spring sale. I left it in the garden.",
    "I paid for a chair for our kitchen at the spring sale and left it in the garden.",
  ]) expect(passageRelevant(ask,report),report).toBe(false);
});

test("a repeated category can still carry a description",()=>{
  const ask="What tickets did we buy at the station?";
  expect(passageRelevant(ask,"We bought the tickets at the station.")).toBe(false);
  expect(passageRelevant(ask,"At the station we bought the tickets for")).toBe(false);
  expect(passageRelevant(ask,"We bought the tickets for two dollars at the station.")).toBe(false);
  expect(passageRelevant(ask,"We bought tickets for the overnight train at the station.")).toBe(true);
  expect(passageRelevant(ask,"We picked up a free map at the station. We paid for our tickets at the kiosk.")).toBe(false);
});
