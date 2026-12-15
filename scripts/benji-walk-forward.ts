import {readFileSync} from "node:fs";
import {runWalkForward} from "../src/lib/research/walk-forward";
const [dataset,config]=process.argv.slice(2);
if(!dataset||!config)throw Error("Provide local dataset and fixed walk-forward configuration");
console.log(JSON.stringify(runWalkForward(JSON.parse(readFileSync(dataset,"utf8")),JSON.parse(readFileSync(config,"utf8")))));
