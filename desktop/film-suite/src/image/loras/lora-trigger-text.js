// Lane w14-img item 2 (IMG-048, Image owner decision 5: switched off = text gone). A LoRA that leaves the active set
// (switched off or removed, by hand or by Hermes' pick_template) takes its trigger words out of the prompt; switched
// on again it puts back the words it took; a removed LoRA forgets them. Reference: Fooocus / A1111 styles write their
// text into the prompt the user sees, nothing is appended at submit.
import { useEffect, useRef } from "../../shared/util/react.js";
import { loraWords } from "./lora-browser.js";

function useLoraTriggerText({ w, loraLib, typed, blocks }) {
  const loraTookRef = useRef({})
  const loraWordsRef = useRef({})
  const activeLoraKey = w.selectedLoraOptions.map(option => option.key).join('|')
  const activeLoraPrev = useRef(null)
  for (const option of w.selectedLoraOptions) loraWordsRef.current[option.key] = loraWords(option, loraLib.loras)
  useEffect(() => {
    const now = activeLoraKey ? activeLoraKey.split('|') : []
    const before = activeLoraPrev.current
    activeLoraPrev.current = now
    if (!before) return
    const gone = before.filter(key => !now.includes(key)), back = now.filter(key => !before.includes(key))
    const drop = []
    const listed = new Set(w.pickedLoraOptions.map(option => option.key))
    for (const key of gone) { const words = (loraWordsRef.current[key] || []).filter(word => typed.includes(word)); if (words.length) { if (listed.has(key)) loraTookRef.current[key] = words; drop.push(...words) } }
    const put = []
    for (const key of back) { put.push(...(loraTookRef.current[key] || [])); delete loraTookRef.current[key] }
    if (drop.length) blocks.dropTriggers(drop)
    else if (put.length) blocks.insertTriggers(put)
  }, [activeLoraKey])
}

export { useLoraTriggerText };
