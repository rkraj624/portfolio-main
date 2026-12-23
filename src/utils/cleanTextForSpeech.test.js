import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanTextForSpeech } from './cleanTextForSpeech.js';

test('returns empty string for null, undefined, empty, and whitespace inputs', () => {
  assert.equal(cleanTextForSpeech(''), '');
  assert.equal(cleanTextForSpeech('   \n\t  '), '');
  assert.equal(cleanTextForSpeech(null), '');
  assert.equal(cleanTextForSpeech(undefined), '');
});

test('removes bold, italic, bold-italic, strikethrough, and heading syntax', () => {
  const input = [
    '# Professional Summary',
    '## Core **Backend** Skills',
    'Built *high-throughput* and ***scalable*** ~~legacy~~ systems.',
  ].join('\n');

  const output = cleanTextForSpeech(input);
  assert.equal(
    output,
    'Professional Summary. Core Backend Skills. Built high-throughput and scalable legacy systems.'
  );
  assert.doesNotMatch(output, /[#*~]/);
});

test('removes horizontal rules (---, ***, ___, spaced dashes)', () => {
  const input = [
    'Experience',
    '---',
    'Skills',
    '***',
    'Projects',
    '___',
    'Education',
    '- - -',
    'Achievements',
  ].join('\n');

  const output = cleanTextForSpeech(input);
  assert.equal(output, 'Experience. Skills. Projects. Education. Achievements.');
  assert.doesNotMatch(output, /---|(\*\*\*)|___/);
});

test('converts two-column Markdown table into natural spoken text without pipes', () => {
  const input = [
    '| Metric | Impact |',
    '| --- | --- |',
    '| Latency | 65% reduction |',
    '| Failure rate | 60% reduction |',
  ].join('\n');

  const output = cleanTextForSpeech(input);
  assert.equal(output, 'Latency: 65% reduction. Failure rate: 60% reduction.');
  assert.doesNotMatch(output, /[|]|---/);
});

test('converts multi-column Markdown table with alignment markers and <br> tags', () => {
  const input = [
    '| Project | Tech Stack | Outcome |',
    '| :--- | :---: | ---: |',
    '| **Bepensa** | Java<br>Spring Boot<br>Kafka | 65% lower latency |',
    '| Mars Sampling | Redis<br/>MySQL | 100% production stability |',
  ].join('\n');

  const output = cleanTextForSpeech(input);
  assert.equal(
    output,
    'Project: Bepensa, Tech Stack: Java, Spring Boot, Kafka, Outcome: 65% lower latency. Project: Mars Sampling, Tech Stack: Redis, MySQL, Outcome: 100% production stability.'
  );
  assert.doesNotMatch(output, /[|*]|<br/i);
});

test('removes bullet symbols, task checkboxes, and normalizes lists', () => {
  const input = [
    'Key Highlights:',
    '- Led **3+** production services',
    '* Designed event-driven Kafka workflows',
    '+ Reduced failures by 60%',
    '• Mentored junior engineers',
    '- [x] Completed AWS deployment',
  ].join('\n');

  const output = cleanTextForSpeech(input);
  assert.equal(
    output,
    'Key Highlights: Led 3+ production services. Designed event-driven Kafka workflows. Reduced failures by 60%. Mentored junior engineers. Completed AWS deployment.'
  );
  assert.doesNotMatch(output, /[•*]/);
});

test('removes HTML tags while preserving technical generics like List<String>', () => {
  const input =
    '<strong>Backend Stack</strong><br>Used Java with <code>List&lt;String&gt;</code> and <em>Map<String, Object></em><br/>Deployed on <span class="badge">AWS</span>.';

  const output = cleanTextForSpeech(input);
  assert.match(output, /Backend Stack\./);
  assert.match(output, /List<String>/);
  assert.match(output, /Map<String, Object>/);
  assert.match(output, /AWS/);
  assert.doesNotMatch(output, /<br|<strong|<\/strong|<code|<em|<span/i);
});

test('removes Markdown links and images while keeping readable text', () => {
  const input =
    'View [Ravi Raja Resume](https://example.com/resume.pdf) or ![Architecture Diagram](https://example.com/arch.png) and visit https://github.com/rkraj624.';

  const output = cleanTextForSpeech(input);
  assert.equal(
    output,
    'View Ravi Raja Resume or Architecture Diagram and visit.'
  );
  assert.doesNotMatch(output, /https?:\/\/|\[|\]/);
});

test('preserves technical terms, snake_case, numbers, percentages, and project names', () => {
  const input =
    'At **Salescode.AI**, Ravi has 3.7+ years of experience with Java, Spring Boot, Apache Kafka, Redis, PostgreSQL, CI/CD, and `user_service_v2`. He solved 750+ DSA problems and achieved 65% latency reduction and 60% fewer failures.';

  const output = cleanTextForSpeech(input);
  assert.match(output, /Salescode\.AI/);
  assert.match(output, /3\.7\+/);
  assert.match(output, /CI\/CD/);
  assert.match(output, /user_service_v2/);
  assert.match(output, /750\+/);
  assert.match(output, /65%/);
  assert.match(output, /60%/);
  assert.doesNotMatch(output, /[*`]/);
});

test('cleans a realistic combined assistant response cleanly', () => {
  const input = [
    '### Ravi Raja — Senior Backend Engineer',
    '',
    '---',
    '',
    'Ravi has **3.7+ years** building scalable Java microservices at [Salescode.AI](https://salescode.ai).',
    '',
    '| Metric | Result |',
    '| --- | --- |',
    '| Latency Reduction | **65%** |',
    '| Failure Reduction | **60%** |',
    '',
    '- Owned **Bepensa** (Coca-Cola Mexico)<br>- Built **Mars Sampling** rewards engine',
    '',
    '---',
    '```java',
    'System.out.println("ignored");',
    '```',
  ].join('\n');

  const output = cleanTextForSpeech(input);
  assert.doesNotMatch(output, /[|#`*]|---|<br|```|https?:/i);
  assert.match(output, /Ravi Raja, Senior Backend Engineer\./);
  assert.match(output, /3\.7\+ years/);
  assert.match(output, /Salescode\.AI/);
  assert.match(output, /Latency Reduction: 65%\./);
  assert.match(output, /Failure Reduction: 60%\./);
  assert.match(output, /Owned Bepensa \(Coca-Cola Mexico\)\. Built Mars Sampling rewards engine\./);
  assert.doesNotMatch(output, /\.\s+-\s+Built/);
});

test('does not mutate or rely on external state when invoked repeatedly', () => {
  const input = '| Skill | Level |\n| --- | --- |\n| Java | **Expert** |';
  const snapshot = input;
  const first = cleanTextForSpeech(input);
  const second = cleanTextForSpeech(input);
  assert.equal(input, snapshot);
  assert.equal(first, second);
  assert.equal(first, 'Java: Expert.');
});
