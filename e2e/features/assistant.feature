Feature: The assistant
  Claude changes a programme or fixes a live game by proposing changes, which
  the host accepts or discards. Claude's side is scripted here.

  Scenario: Claude changes a programme, and it's undone like any other edit
    Given a host has a new programme called "Draft"
    And Claude will rename the programme to "Animal quiz" and add a rule "Welcome"
    When the host gives the assistant a key
    And the host asks Claude "Call it Animal quiz and welcome people"
    Then Claude proposes "Change the name"
    And Claude proposes "Add rule “Welcome”"
    And the programme is still called "Draft"
    When the host accepts the changes
    Then the programme is now called "Animal quiz"
    When the host undoes "Claude’s changes"
    Then the programme is now called "Draft"

  Scenario: Claude puts a score right in a live game
    Given a host has created a game called "Oops"
    And "Alice" and "Bob" have asked to join
    And Claude will give "Bob" 7 points
    When the host lets everyone in
    And the host gives the assistant a key
    And the host asks Claude "Bob should have 7 points"
    Then Claude proposes "Set player:Bob score to 7"
    When the host accepts the changes
    Then every player sees that "Bob" has 7 points

  Scenario: Claude carries on after the connection drops
    Given a host has a new programme called "Draft"
    And Claude will rename the programme to "Animal quiz" and add a rule "Welcome"
    And the connection to Claude drops once
    When the host gives the assistant a key
    And the host asks Claude "Call it Animal quiz and welcome people"
    Then Claude proposes "Change the name"

  Scenario: A suggestion can be changed before it's sent
    Given a host has a new programme called "Draft"
    When the host gives the assistant a key
    And the host picks the suggestion "Write 10 new questions about animals"
    Then "Write 10 new questions about animals" is ready to edit and send
