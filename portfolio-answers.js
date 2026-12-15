// Resolve portfolio questions from the published cards before searching study notes.
function portfolioAnswer(question, projects, context = null, model = null) {
  const q = question.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const reply = answer => ({ answer, sources: [] });
  const privateTopic = /\b(married|marriage|marital status|divorced|spouse|wife|husband|girlfriend|boyfriend|dating|relationship status|love life|private life|personal life|sexual orientation|date of birth|birthday|home address|personal email)\b/;
  const privateQuestion = /\b(?:are you|is mashrur) (?:single|engaged|in a relationship)|\bhow old (?:are you|is mashrur)\b|\b(?:your|his|mashrur s|do you have(?: any)?) (?:kids|children|family|parents|religion|age|salary)\b/;
  if (privateTopic.test(q) || privateQuestion.test(q)) {
    return reply('I keep personal matters private. I’m happy to discuss my professional experience, projects or skills.');
  }

  // Only publish the city and contact number approved for the portfolio.
  const location = /\bwhere (?:are you|is mashrur(?: hossain khan)?) (?:located|based)\b|\bwhere (?:do you|does mashrur) live\b|\b(?:your|mashrur s) (?:current )?location$|\bwhat city are you in\b/;
  const phone = /\b(?:your|his|mashrur s) (?:(?:personal|work|business) )?(?:phone|mobile|contact|cell)(?: (?:no|number))?$|^(?:phone|mobile|contact) (?:no|number)$|\bhow (?:can|do) i call you\b/;
  const contact = [];
  if (location.test(q)) contact.push('I’m based in Melbourne, Australia.');
  if (phone.test(q.replace(/ (?:please|pls)$/, ''))) contact.push('You can call me on 0426 366 388 (+61 426 366 388).');
  if (contact.length) return reply(contact.join(' '));

  const nearby = /\b(near me|close to me|nearby|around me|near my location|in my area)\b/;
  const places = /\b(coffee shops?|cafes?|restaurants?|hotels?|pharmacies|pharmacy|gas stations?|petrol stations?|supermarkets?|shops?|pizza|atms?)\b/;
  if (nearby.test(q) || (places.test(q) && /\b(nearest|closest|find|recommend|best|directions)\b/.test(q))) {
    return reply('I can’t check your location or look up nearby places. Try a maps app for local recommendations.');
  }
  if (/\b(weather|sports scores?|lottery results?|stock prices?|horoscope|today s news|latest news)\b/.test(q)) {
    return reply('I focus on Mashrur’s portfolio. Ask me about projects, work experience or technical notes.');
  }
  if (/^(hi|hello|hey|good morning|good evening)( mashrur( ai)?)?$/.test(q)) {
    return reply('Hi! What would you like to know about my work or projects?');
  }
  const journey = q.replace(/\bartificial intelligence\b/g, 'ai');
  if (/\b(?:ai journey|journey (?:in|into|with) ai|(?:your|my|mashrur s) ai (?:experience|background)|(?:your|my|mashrur s) (?:experience|background) (?:in|with) ai)\b/.test(journey)
      || /\bhow did (?:you|mashrur) (?:get into ai|get started (?:with|in) ai|start (?:learning|using) ai)\b/.test(journey)) {
    return {
      answer: 'I explored how ChatGPT, Cursor, Copilot and Codex can help me plan, write and review code. Then I built Mashrur AI so visitors could ask questions about my work.\n\nI used Node.js, Gemini and pgvector on Neon to search my blog posts, AWS notes and CVs. One early test taught me a lot. When I asked “Tell me about yourself,” the search returned AWS notes. I fixed it by recognising introduction questions and searching only my CVs.',
      sources: ['Blog post 40', 'Blog post 42'],
    };
  }

  const modelQuestion = /\b(?:what|which) (?:ai |language |gemini |llm )?(?:model|llm|ai)\b.*\b(?:you|mashrur ai|this chatbot|this assistant)\b|\b(?:your|the chatbot s) (?:ai |language )?model\b|\b(?:are you|do you use) (?:gemini|chatgpt|gpt)\b/;
  if (modelQuestion.test(q)) {
    // The browser delegates this question to the server, which owns the model config.
    return model ? reply(`I use Google Gemini (${model}) to generate answers and gemini-embedding-001 to search Mashrur’s notes.`) : null;
  }

  if (/\bhow (?:are you|you are|were you|was mashrur ai|is mashrur ai|was this (?:chatbot|assistant)) (?:built|made|created|developed)\b|\bhow (?:does mashrur ai|do you|does this chatbot) work$/.test(q)) {
    return {
      answer: 'I’m Mashrur AI, a portfolio assistant built with JavaScript and Node.js. For questions about my notes, Gemini turns your question into a vector. I search Neon PostgreSQL with pgvector for relevant passages, then Gemini uses them to write an answer. For project lists, I use the project cards on this page.',
      sources: ['Blog post 42'],
    };
  }

  const more = /^(?:(?:show|tell|give) me )?(?:any (?:others?|more|else)|what else|anything else|more|others?)(?: projects?)?(?: please)?$/.test(q);
  const listing = /\b(?:what|which|any|more|other|show|list|your|some|all|built|portfolio)\b/.test(q) && /\bprojects\b/.test(q);
  if (!projects.length || !(listing || q === 'projects' || (more && context))) return null;

  const filter = more && context ? context.filter : q;
  const exclusion = /(?:except|besides|apart from|other (?:projects )?th[ae]n|non|excluding) hubspot( cms)?/.exec(filter);
  const candidates = projects.filter(p => {
    const text = (p.title + ' ' + p.description).toLowerCase();
    if (exclusion) return !text.includes(exclusion[1] ? 'hubspot cms' : 'hubspot');
    const tech = filter.match(/\b(hubspot|java|mern|aws|crm|spring boot)\b/)?.[0];
    return !tech || text.includes(tech);
  });
  const previous = more || /\b(other|more|else|another)\b/.test(q) ? (context?.seen || []) : [];
  if (exclusion?.[1]) {
    candidates.sort((a, b) => Number(/hubspot/i.test(a.title)) - Number(/hubspot/i.test(b.title)));
  }
  const available = candidates.filter(p => !previous.includes(p.title));
  const batch = available.slice(0, 3);
  const lines = batch.map(p => '• ' + p.title + ' — ' + p.description.split(/(?<=\.)\s/)[0]);
  return {
    answer: !candidates.length ? 'I couldn’t find a matching project in the portfolio list.'
      : !batch.length && !more && exclusion
        ? 'We’ve covered these examples already: ' + candidates.slice(0, 3).map(p => p.title).join(', ') + '.'
      : !batch.length ? 'That covers the matching projects listed on my portfolio.'
      : lines.join('\n\n') + (available.length > batch.length ? '\n\nAsk “Any others?” for more.' : ''),
    sources: ['Portfolio projects'],
    context: { filter, seen: [...previous, ...batch.map(p => p.title)] },
  };
}

if (typeof module !== 'undefined') module.exports = portfolioAnswer;
