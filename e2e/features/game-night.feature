Feature: Game night
  A host runs a game show from one device. Players join on their phones by
  game code, the host lets them in, and everything after that happens over
  Realtime.

  Background:
    Given a host has created a game called "E2E night"
    And "Alice" and "Bob" have asked to join
    When the host lets everyone in
    Then "Alice" and "Bob" are in the game
    And everyone is connected

  Scenario: The earliest buzz wins and the score reaches every player
    When the host shows a buzzer
    And "Alice" buzzes
    And "Bob" buzzes
    Then the host sees that "Alice" buzzed first
    And the host sees how far behind "Alice" "Bob" buzzed
    And "Alice"'s buzzer says "You're first!"
    And "Bob"'s buzzer says "Too slow"
    When the host marks "Alice" correct
    And the host clears the screens
    Then every player sees that "Alice" has 1 point

  Scenario: Answers to a question are private to each player
    When the host asks "Name a famous horse"
    And "Alice" answers "Phar Lap"
    And "Bob" answers "Black Beauty"
    Then the host sees the answer "Phar Lap"
    And the host sees the answer "Black Beauty"
    But "Alice" cannot see the answer "Black Beauty"

  Scenario: A kicked player is removed from the game
    When the host kicks "Bob"
    Then "Bob" is told they have been removed
    And "Bob" is no longer in the host's player list

  Scenario: The host sees who is still writing, and is warned before their text is lost
    When the host asks "Name a famous horse"
    And "Alice" types "Phar" without sending it
    Then the host sees that "Alice" is writing an answer
    When the host tries to show a buzzer
    Then the host is warned that "Alice" has unsent text
    When the host shows it anyway
    Then "Alice"'s buzzer says "BUZZ"

  Scenario: Fixing a typo keeps what players have typed and sent
    When the host asks "Name a famus horse"
    And "Bob" answers "Black Beauty"
    And "Alice" types "Phar" without sending it
    And the host edits the question to "Name a famous horse"
    Then "Alice" sees the question "Name a famous horse"
    And "Alice" still has "Phar" typed
    And "Bob" still has "Black Beauty" sent
    And the host sees the answer "Black Beauty"

  Scenario: Teams play for team points, and secret tags stay secret
    When the host makes teams "red, blue"
    And the host puts "Alice" on team "red"
    And the host puts "Bob" on team "blue"
    Then "Alice" sees "You're on team red"
    And "Bob" sees "You're on team blue"
    When the host shows a buzzer to players tagged "team::red"
    Then "Alice"'s buzzer says "BUZZ"
    But "Bob" has no buzzer
    When the host gives team "red" a point
    Then every player sees that team "red" has 1 point
    When the host adds a tag "traitor" that only its holders can see
    And the host gives "Bob" the tag "traitor"
    Then "Bob" sees that they are "traitor"
    But "Alice" cannot see "traitor"

  Scenario: Different players see different things at the same time
    When the host shows a buzzer to "Alice"
    And the host shows the message "You are the imposter" to "Bob"
    Then "Alice"'s buzzer says "BUZZ"
    And "Bob" sees "You are the imposter"

  Scenario: The host prepares a scene and publishes it all at once
    When the host shows a buzzer
    And the host adds the message "You are the imposter" for "Bob" to the next scene
    And the host adds a buzzer for "Alice" to the next scene
    Then "Bob"'s buzzer says "BUZZ"
    But "Bob" cannot see "You are the imposter"
    When the host publishes the scene
    Then "Bob" sees "You are the imposter"
    And "Alice"'s buzzer says "BUZZ"

  Scenario: The host corrects a team's points in the inspector
    When the host makes teams "red, blue"
    And the host sets "score" of "team::blue" to "5" in the inspector
    Then every player sees that team "blue" has 5 points

  Scenario: A long scoreboard shows the leaders and your own team, with the rest a tap away
    When the host makes teams "a, b, c, d, e, f, g"
    And the host puts "Alice" on team "g"
    Then "Alice" sees the top 5 teams and their own team "g" below them
    And screenshots are taken as "preview"
    When "Alice" shows all teams
    Then "Alice" sees 7 teams on the scoreboard
    And screenshots are taken as "expanded"

  Scenario: A rule gives whoever buzzes first a point
    When the host adds the example rule "Point for the buzz winner"
    And the host applies the rules
    And the host shows a buzzer
    And "Bob" buzzes
    Then the host sees that "Bob" buzzed first
    When the host clears the screens
    Then every player sees that "Bob" has 1 point

  Scenario: A rule behind a host button counts down to a buzzer on every phone
    When the host adds the example rule "Countdown to a buzzer"
    And the host applies the rules
    And the host presses the "Countdown" button
    Then "Alice" sees "3"
    And "Bob"'s buzzer says "BUZZ"
    When the host adds the example rule "Right answer scores"
    And the host adds the example rule "First to 10 wins"
    Then screenshots are taken as "rules"
