// Trader Awareness Test: four question sets (A-D). Members get a different set at each quarterly retest,
// so nobody remembers the old answers. Built on simple psychology rules to keep answers honest:
//  - most questions are about everyday life, not trading, so there is no "good trader" answer to guess
//  - "pair" questions ask to pick between two equally good sides (forced choice)
//  - "gut" questions show a soft 10-second bar, so people answer by feel
//  - each set asks two ideas twice in other words ("twins"); clashing answers lower the answer confidence
// Every answer points at one style: scalp | trend | counter | swing. Members never see these keys.

const SETS = {
  A: [
    { k: 'pick', t: "You're in a long queue at the airport. A new counter opens far away.", a: [['Run for it right away', 'scalp'], ['Wait to see if it really moves faster, then go', 'trend'], ['Stay. Everyone will rush there', 'counter'], ["Doesn't matter, I came early", 'swing']] },
    { k: 'pair', t: 'Which is more like you?', a: [['I like to finish things quickly', 'scalp'], ['I like to finish things properly', 'swing']], twin: 'a1' },
    { k: 'gut', t: 'A coin lands heads 6 times in a row. The next one is...', a: [["Heads again, it's on a run", 'trend'], ["Tails, it's due", 'counter'], ["50/50. I wouldn't bet", 'swing'], ["I'd bet small on a few quick flips", 'scalp']] },
    { k: 'pick', t: 'In a strategy game you usually...', a: [['Attack early and keep up the pressure', 'scalp'], ["Build up, then push once you're ahead", 'trend'], ['Let others fight, then hit the weak one', 'counter'], ['Plan the whole game from the start', 'swing']] },
    { k: 'pair', t: 'Which is more like you?', a: [["I'd rather be early and sometimes wrong", 'counter'], ["I'd rather be late and usually right", 'trend']], twin: 'a2' },
    { k: 'pick', t: 'Everyone at work loves a new phone. A friend says it will flop.', a: [["I'd bet against the crowd now", 'counter'], ["I'd wait for proof either way", 'trend'], ["I'd buy and resell it fast", 'scalp'], ["I'll see how it looks in a year", 'swing']] },
    { k: 'pair', t: 'A long task with no reward until the end feels...', a: [['Draining. I like quick wins', 'scalp'], ['Fine. The big reward is worth it', 'swing']], twin: 'a1' },
    { k: 'gut', t: 'You make a mistake at work. You usually...', a: [['Fix it fast and move on', 'scalp'], ['Stop and find out why', 'swing'], ['Do the opposite next time', 'counter'], ['Wait for the next clear chance to make up for it', 'trend']] },
    { k: 'pick', t: 'On a road trip, traffic stops dead.', a: [['Take the first exit and find another way', 'scalp'], ['Stay in the lane that is moving best', 'trend'], ['Take the empty lane everyone avoids', 'counter'], ['Stop for food and wait it out', 'swing']] },
    { k: 'pair', t: 'Which hurts more?', a: [['Missing a big move', 'trend'], ['Buying right at the top', 'counter']], twin: 'a2' },
    { k: 'pick', t: 'Your favourite way to spend a free Saturday...', a: [['Lots of short plans, always moving', 'scalp'], ['One big activity I really enjoy', 'trend'], ['Something nobody else is doing', 'counter'], ['Nothing planned, I take it slow', 'swing']] },
    { k: 'gut', t: 'A friend asks for a fast yes or no on a trip next week.', a: [['Yes, sounds fun', 'scalp'], ['Who else is going?', 'trend'], ["No, everyone's going there", 'counter'], ['Let me think about it for a day', 'swing']] },
  ],
  B: [
    { k: 'pick', t: 'A shop has a one-hour flash sale.', a: [['I grab a few deals in minutes', 'scalp'], ['I buy what keeps selling out', 'trend'], ['I buy what nobody wants, cheap', 'counter'], ['I skip it. I buy when I need things', 'swing']] },
    { k: 'pair', t: 'Which is more like you?', a: [['I act first and adjust later', 'scalp'], ['I plan first and act once', 'swing']], twin: 'b1' },
    { k: 'gut', t: 'A crowd runs past you in the street.', a: [['Run with them', 'trend'], ['Walk the other way', 'counter'], ["Look around fast and decide", 'scalp'], ['Keep walking, it will make sense later', 'swing']] },
    { k: 'pick', t: 'In a football match your team is 2-0 up.', a: [['Keep attacking, go for more goals', 'trend'], ['Score fast on the counter-attack', 'scalp'], ['Expect the other side to come back', 'counter'], ['Slow it down and see out the game', 'swing']] },
    { k: 'pair', t: 'Which is more like you?', a: [['I trust what is working right now', 'trend'], ['I look for what everyone is missing', 'counter']], twin: 'b2' },
    { k: 'pick', t: 'Your phone battery is at 10%.', a: [['Quick charge for 5 minutes, good enough', 'scalp'], ['Charge fully before I go out', 'swing'], ["I'll keep using it till it dies", 'trend'], ['Turn it off, I need a break anyway', 'counter']] },
    { k: 'pair', t: 'A project at work takes months. You feel...', a: [['Calm. Big things take time', 'swing'], ['Restless. I want to see progress today', 'scalp']], twin: 'b1' },
    { k: 'gut', t: 'A video goes viral. Your first thought is...', a: [['Share it now', 'scalp'], ['It will keep growing for days', 'trend'], ["It's already too late, it's everywhere", 'counter'], ["I'll watch it later if I remember", 'swing']] },
    { k: 'pick', t: 'In a board game you are losing badly.', a: [['Take more risks to catch up', 'scalp'], ['Play solid and wait for a chance', 'trend'], ['Do the move nobody expects', 'counter'], ['Accept it and learn for next game', 'swing']] },
    { k: 'pair', t: 'Which feels better?', a: [['Riding something that keeps going', 'trend'], ['Being right when everyone else was wrong', 'counter']], twin: 'b2' },
    { k: 'pick', t: 'How do you read a long book?', a: [['Skim fast, find the best parts', 'scalp'], ['Read in order, keep the story going', 'trend'], ['Read the ending first', 'counter'], ['A few pages a day for weeks', 'swing']] },
    { k: 'gut', t: 'Someone offers a deal that ends in 60 seconds.', a: [['Take it', 'scalp'], ['Only if others already took it', 'trend'], ['No. Pressure means a bad deal', 'counter'], ["Let it go. There's always another", 'swing']] },
  ],
  C: [
    { k: 'pick', t: 'At a buffet you...', a: [['Take small plates many times', 'scalp'], ['Go back for what everyone likes', 'trend'], ['Try the dish nobody touched', 'counter'], ['Take one big plate and sit down', 'swing']] },
    { k: 'pair', t: 'Which is more like you?', a: [['Many small wins', 'scalp'], ['A few big wins', 'swing']], twin: 'c1' },
    { k: 'gut', t: 'The price of something you want drops 30% today.', a: [['Buy now', 'scalp'], ['Wait, it may keep falling', 'trend'], ['Buy more than I need, it will bounce', 'counter'], ['Check again next month', 'swing']] },
    { k: 'pick', t: 'Your team at work disagrees with you.', a: [['I make a quick call and move on', 'scalp'], ['I go with the team once it is clear', 'trend'], ['I stick to my view, they will see', 'counter'], ['I sleep on it before I decide', 'swing']] },
    { k: 'pair', t: 'Which is more like you?', a: [['When something is going up, I want in', 'trend'], ['When something is going up, I get careful', 'counter']], twin: 'c2' },
    { k: 'pick', t: 'Choosing a holiday...', a: [['Last-minute deal, leave tomorrow', 'scalp'], ['The place everyone says is great this year', 'trend'], ['The quiet place nobody goes to', 'counter'], ['Planned for months, booked early', 'swing']] },
    { k: 'pair', t: 'Waiting a whole day for one thing to happen is...', a: [["Hard. I'd find something else to do", 'scalp'], ['Okay if it is worth it', 'swing']], twin: 'c1' },
    { k: 'gut', t: 'You hear a loud noise outside.', a: [['Look right away', 'scalp'], ['Check if others are looking', 'trend'], ['Ignore it, people overreact', 'counter'], ["If it matters I'll hear more", 'swing']] },
    { k: 'pick', t: 'You find a shortcut that saves 2 minutes but is bumpy.', a: [['Always take it', 'scalp'], ['Take it if it keeps working', 'trend'], ['Take the long way, everyone uses the shortcut now', 'counter'], ['Not worth the stress', 'swing']] },
    { k: 'pair', t: 'Which is more like you?', a: [['I follow strong momentum', 'trend'], ['I bet on things turning around', 'counter']], twin: 'c2' },
    { k: 'pick', t: 'When you learn a new skill you...', a: [['Try it straight away and learn by mistakes', 'scalp'], ['Copy what works for the best people', 'trend'], ['Do it my own way, different from most', 'counter'], ['Read and plan before I try', 'swing']] },
    { k: 'gut', t: 'A friend says: "Quick, pick a number from 1 to 10."', a: [['7, instantly', 'scalp'], ['Whatever most people pick', 'trend'], ["Something nobody picks, like 1", 'counter'], ['Why?', 'swing']] },
  ],
  D: [
    { k: 'pick', t: 'Your car needs fuel and the cheap station is far.', a: [['Fill a little here, fast', 'scalp'], ['Go where the line is moving', 'trend'], ['Go to the far one, nobody bothers', 'counter'], ['Fill up fully once a week anyway', 'swing']] },
    { k: 'pair', t: 'Which is more like you?', a: [['I get bored fast', 'scalp'], ['I can wait for a long time', 'swing']], twin: 'd1' },
    { k: 'gut', t: 'Your favourite team just lost 3 games in a row.', a: [["They'll lose the next one too", 'trend'], ["They're due a win", 'counter'], ['I only care about the next match', 'scalp'], ['Judge them at the end of the season', 'swing']] },
    { k: 'pick', t: 'At a party you...', a: [['Talk to lots of people for a few minutes', 'scalp'], ['Join the group that is having the most fun', 'trend'], ['Find the one person standing alone', 'counter'], ['Stay with one friend all night', 'swing']] },
    { k: 'pair', t: 'Which is more like you?', a: [['I wait for the crowd to show the way', 'trend'], ['I move before the crowd', 'counter']], twin: 'd2' },
    { k: 'pick', t: 'Saving money...', a: [['I spend small and often', 'scalp'], ['I add more when things go well', 'trend'], ['I save when everyone else spends', 'counter'], ['Fixed amount every month, no matter what', 'swing']] },
    { k: 'pair', t: 'A goal that takes a year feels...', a: [['Too far away to care about', 'scalp'], ['Exciting to plan for', 'swing']], twin: 'd1' },
    { k: 'gut', t: 'The lift is slow. You...', a: [['Take the stairs', 'scalp'], ['Wait, it is coming', 'trend'], ['Press the other button', 'counter'], ["Don't mind waiting", 'swing']] },
    { k: 'pick', t: 'A new restaurant opens with a long line.', a: [['Grab something quick nearby instead', 'scalp'], ['Join the line, it must be good', 'trend'], ['Go to the empty one next door', 'counter'], ['Go in a few weeks when it is calm', 'swing']] },
    { k: 'pair', t: 'Which is more like you?', a: [['If it works, I keep doing it', 'trend'], ['If it works for everyone, it will stop working', 'counter']], twin: 'd2' },
    { k: 'pick', t: 'Packing for a trip...', a: [['10 minutes before I leave', 'scalp'], ['A list I follow every time', 'trend'], ['Pack light, I buy what I need there', 'counter'], ['Days ahead, everything planned', 'swing']] },
    { k: 'gut', t: 'Someone cuts in front of you in a queue.', a: [['Say something right away', 'scalp'], ['See if others react first', 'trend'], ['Let it go, it is not worth it', 'swing'], ['Go to another queue', 'counter']] },
  ],
};

const ORDER = ['A', 'B', 'C', 'D'];
module.exports = { SETS, ORDER };
