# Personal statement

Early in my computer science studies, I relied heavily on AI coding tools for side projects and small scripts. The loop felt fast: describe a function, paste the output into my editor, run a handful of unit tests, and move on once they passed.

That habit broke when I ran an LLM-generated deduplication helper on a real log export instead of my tiny test fixture. On the fixture it finished right away; on the real export it stalled. Reading the code closely, I traced the slowdown to repeated list scans and `list.pop(0)` calls inside the main loop. Every unit test had passed, yet the function still degraded quadratically on distinct inputs.

My first idea was to build a single-prompt LLM reviewer that read a function and returned a faster version. That broke down almost immediately. Without running the code, the model guessed. Sometimes it turned a loop into a list comprehension, left the quadratic scan untouched, and called it $O(n)$. Other times it swapped in a dictionary or heap and silently broke duplicate handling or empty-input behavior while sounding confident in its explanation.

Those failures pushed me toward a stricter rule: check the outputs before looking at the speedup, and measure runtime scaling across multiple input sizes instead of trusting a model's text summary. I built WorstCaseDuel around that rule.

My first checker had its own bug. If the original function sorted a list in place, the proposed rewrite saw an already sorted list. I could get a passing test for the wrong reason. I started copying the input twice. That led to a second question. If a function is supposed to sort a list in place, what does it mean for two implementations to return the same value? Both can return None while leaving different lists behind. The checker now compares the arguments after each call too.

The most useful number from my first 12-task pilot was four. On the seven tasks with comparable timings across all three workflows, my adversarial approach beat static prompting on four. Static prompting passed more tasks overall. I ran one trial with unequal budgets, and the optimizer saw the evaluation generators. I had been excited about a 467.77× speedup on autocomplete. Looking at the generated words changed my interpretation. The same word appeared over and over, so counting duplicates once was unusually effective.

I want to find out how far those improvements travel. My next experiment would hide the final workloads from both models, vary the fraction of duplicate words, and track when the simpler solution catches up. I am interested in building evaluation tools that make it easy to find the case where my favorite result stops holding.
